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
        if len(calls) == 1 and "Create sample.txt" in body["messages"][-1]["content"]:
            delta = {"role":"assistant","tool_calls":[{"index":0,"id":"call_1","type":"function",
                "function":{"name":"write_file","arguments":json.dumps({"path":"sample.txt","content":"sample"})}}]}
        else:
            delta = {"role":"assistant","content":"Task complete."}
        def event(d, finish=None):
            return "data: " + json.dumps({"id":"chatcmpl-test","model":"gpt-4.1-mini","created":1,
                "object":"chat.completion.chunk","choices":[{"index":0,"delta":d,"finish_reason":finish}]}) + "\n\n"
        stream = event(delta) + event({}, "tool_calls" if "tool_calls" in delta else "stop") + "data: [DONE]\n\n"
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
        if request.url.path.endswith("/messages"):
            calls.append(body)
            events = [
                dict(type="message_start", message=dict(id="msg_123", type="message", role="assistant",
                     content=[], model=body["model"], stop_reason=None, stop_sequence=None,
                     usage=dict(input_tokens=10, output_tokens=1))),
                dict(type="content_block_start", index=0, content_block=dict(type="text", text="")),
                dict(type="content_block_delta", index=0, delta=dict(type="text_delta", text="Answer")),
                dict(type="content_block_stop", index=0),
                dict(type="message_delta", delta=dict(stop_reason="end_turn", stop_sequence=None),
                     usage=dict(output_tokens=3)),
                dict(type="message_stop")]
            stream = "".join("event: "+event["type"]+"\ndata: "+json.dumps(event)+"\n\n" for event in events)
            return httpx.Response(200,request=request,headers={"content-type":"text/event-stream"},content=stream)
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
    routes.clear()
    with patch.object(httpx.Client,"send",account):
        for i,(provider,base,model) in enumerate([
            ("Claude","https://api.anthropic.com/v1","claude-sonnet-4-6"),
            ("DeepSeek","https://api.deepseek.com","deepseek-flash")]):
            worker.turn(dict(id=15+i,secret="fake-api-key",method="key",provider=provider,
                             route=dict(base=base,model=model),history=[dict(role="user",text="hello [Image #1]")],
                             parts=[dict(type="text",text="[Image #1]"),
                                    dict(type="image_url",image_url=dict(url="data:image/jpeg;base64,YQ=="))],
                             character="Yumi",private=True))
            path = "/messages" if provider == "Claude" else "/chat/completions"
            assert routes[-1][:2] == (base+path,model), routes
            assert "image/jpeg" in json.dumps(calls[-1]["messages"]), provider
            if provider == "Claude":
                assert "cache_control" in json.dumps(calls[-1]), "Missing Claude cache markers"
    # Hermes creates a new agent per turn. Ensure its routing scope survives.
    calls.clear()
    with patch.object(httpx.Client,"send",respond):
        for i, key in enumerate(["zw-chat-a", "zw-chat-a", "zw-chat-b"]):
            worker.turn(dict(id=17+i,provider="OpenAI",secret="fake-key",character="Yumi",
                history=[dict(role="user",text="Hello")],cacheKey=key,private=False))
    keys = [body.get("prompt_cache_key") for body in calls]
    assert len(keys) == 3 and keys[0] and keys[0] == keys[1] and keys[1] != keys[2], keys
    os.chdir(root)
