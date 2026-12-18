"""Exercise the real agent and filesystem tool with simulated provider streams."""
import json
import os
from pathlib import Path
import sys
import tempfile

root = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(root))
with tempfile.TemporaryDirectory() as folder:
    os.environ["HOME"] = os.environ["HERMES_HOME"] = folder
    os.chdir(folder)
    import hermes_worker as worker
    import httpx
    import socket
    from unittest.mock import patch

    def offline(*args, **kwargs):
        raise OSError("Offline Hermes fixture")
    socket.socket.connect = offline
    calls = []
    def respond(self, request, **kwargs):
        if not request.url.path.endswith("/chat/completions"):
            return httpx.Response(404, request=request)
        body = json.loads(request.content)
        calls.append(body)
        if len(calls) == 1:
            delta = {"role":"assistant","tool_calls":[{"index":0,"id":"call_1","type":"function",
                "function":{"name":"write_file","arguments":json.dumps({"path":"sample.txt","content":"sample"})}}]}
        else:
            delta = {"role":"assistant","content":"Task complete."}
        def event(d, finish=None):
            return "data: " + json.dumps({"id":"chatcmpl-test","model":"gpt-4.1-mini","created":1,
                "object":"chat.completion.chunk","choices":[{"index":0,"delta":d,"finish_reason":finish}]}) + "\n\n"
        stream = event(delta) + event({}, "tool_calls" if len(calls)==1 else "stop") + "data: [DONE]\n\n"
        return httpx.Response(200,request=request,headers={"Content-Type":"text/event-stream"},content=stream)
    with patch.object(httpx.Client,"send",respond):
        worker.turn(dict(id=12,provider="OpenAI",secret="fake-key",character="Yumi",
            history=[dict(role="user",text="Create sample.txt with the word sample.")],private=False))
    assert len(calls)==2, len(calls)
    assert Path("sample.txt").read_text().strip()=="sample", str(calls[-1]["messages"][-1])[:400]
    assert calls[-1]["messages"][-1]["role"]=="tool"
    routes = []
    def account(self, request, **kwargs):
        body = json.loads(request.content)
        routes.append((str(request.url),body.get("model"),len(body.get("tools",[]))))
        if request.url.path.endswith("/chat/completions"):
            return respond(self, request, **kwargs)
        message = {"id":"msg_1","type":"message","role":"assistant","status":"completed",
                   "content":[{"type":"output_text","text":"Plan reply","annotations":[]}]}
        result = {"object":"response","id":"resp_1","status":"completed","output":[message],
                  "model":"gpt-5.4","created_at":1,"error":None}
        events = [{"type":"response.output_text.delta","delta":"Plan reply","output_index":0,
                   "content_index":0,"item_id":"msg_1"},
                  {"type":"response.output_item.done","item":message,"output_index":0},
                  {"type":"response.completed","response":result}]
        stream = "".join("data: "+json.dumps(event)+"\n\n" for event in events)
        return httpx.Response(200,request=request,headers={"content-type":"text/event-stream"},content=stream)

    with patch.object(httpx.Client,"send",account):
        for i,provider in enumerate(["OpenAI","OpenRouter"]):
            worker.turn(dict(id=13+i,secret="fake-plan",method="account",provider=provider,
                             model="gpt-5.4",history=[dict(role="user",text="hello")],
                             character="Yumi",private=True))
    assert [(url,model) for url,model,_ in routes] == [
        ("https://api.openai.com/v1/responses","gpt-5.4"),
        ("https://openrouter.ai/api/v1/chat/completions","openai/gpt-4.1-mini")], routes
    assert all(count for _,_,count in routes)
    os.chdir(root)
