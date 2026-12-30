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

    # A Claude Code login on this computer is never borrowed. Both readers are faked.
    from agent import anthropic_credentials as logins, credential_sources
    fake = dict(accessToken="sk-ant-oat-fake", refreshToken="fake", expiresAt=9999999999999)
    with patch.object(logins, "_read_claude_code_credentials_from_keychain", lambda: fake), \
         patch.object(logins, "_read_claude_code_credentials_from_file", lambda: None):
        assert logins.read_claude_code_credentials() is None, "Borrowed a Claude Code login"
        assert not logins.resolve_anthropic_token(), "Resolved a Claude Code login"
        with patch.object(credential_sources, "adopt_external_logins_enabled", lambda: True):
            assert logins.read_claude_code_credentials() == fake, "Login probe is not effective"

    def offline(*args, **kwargs):
        raise OSError("Offline Hermes fixture")
    socket.socket.connect = offline
    calls = []
    def respond(self, request, **kwargs):
        if not request.url.path.endswith("/responses"):
            return httpx.Response(404, request=request)
        body = json.loads(request.content)
        calls.append(body)
        if len(calls) == 1 and "Create sample.txt" in json.dumps(body["input"][-1]):
            item = {"type":"function_call","id":"fc_1","call_id":"call_1","name":"write_file",
                    "arguments":json.dumps({"path":"sample.txt","content":"sample"}),"status":"completed"}
            # GPT marks what it says before a tool as commentary.
            aside = {"id":"msg_0","type":"message","role":"assistant","status":"completed","phase":"commentary",
                     "content":[{"type":"output_text","text":"Let me write that.","annotations":[]}]}
            output = [aside, item]
            events = [{"type":"response.output_item.added","item":{**aside,"content":[]},"output_index":0},
                      {"type":"response.output_text.delta","delta":"Let me write that.","output_index":0,
                       "content_index":0,"item_id":"msg_0"},
                      {"type":"response.output_item.done","item":aside,"output_index":0}]
        else:
            item = {"id":"msg_1","type":"message","role":"assistant","status":"completed",
                    "content":[{"type":"output_text","text":"Task complete.","annotations":[]}]}
            output = [item]
            events = [{"type":"response.output_text.delta","delta":"Task complete.","output_index":0,
                       "content_index":0,"item_id":"msg_1"}]
        events += [{"type":"response.output_item.done","item":item,"output_index":0},
                   {"type":"response.completed","response":{"object":"response","id":"resp_1",
                    "status":"completed","output":output,"model":body["model"],"created_at":1,"error":None}}]
        stream = "".join("data: "+json.dumps(event)+"\n\n" for event in events)
        return httpx.Response(200,request=request,headers={"Content-Type":"text/event-stream"},content=stream)
    def chat(request):
        def event(delta, finish=None):
            return "data: " + json.dumps({"id":"chatcmpl-test","model":"test","created":1,
                "object":"chat.completion.chunk","choices":[{"index":0,"delta":delta,"finish_reason":finish}]}) + "\n\n"
        calls.append(json.loads(request.content))
        stream = event({"role":"assistant","content":"Task complete."}) + event({},"stop") + "data: [DONE]\n\n"
        return httpx.Response(200,request=request,headers={"Content-Type":"text/event-stream"},content=stream)
    with patch.object(httpx.Client,"send",respond):
        worker.turn(dict(id=12,provider="OpenAI",model="gpt-6.1-terra",secret="fake-key",character="Yumi",
            history=[dict(role="user",text="Create sample.txt with the word sample.")],private=False))
    assert len(calls)==2, len(calls)
    assert Path("sample.txt").read_text().strip()=="sample", str(calls[-1]["input"][-1])[:400]
    assert calls[-1]["input"][-1]["type"]=="function_call_output"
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
            return chat(request)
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
    # A quick reply starts at the lowest level, and a task rises to medium after its first tool.
    sent = []
    def tasks(self, request, **kwargs):
        if not request.url.path.endswith(("/responses", "/messages", "/chat/completions")):
            return httpx.Response(404, request=request)
        body = json.loads(request.content)
        sent.append(body)
        args = json.dumps({"path":"sample.txt","content":"sample"})
        first = len(sent) == 1
        if request.url.path.endswith("/responses"):
            item = ({"type":"function_call","id":"fc_1","call_id":"call_1","name":"write_file",
                     "arguments":args,"status":"completed"} if first else
                    {"id":"msg_1","type":"message","role":"assistant","status":"completed",
                     "content":[{"type":"output_text","text":"Done.","annotations":[]}]})
            events = [{"type":"response.output_item.done","item":item,"output_index":0},
                      {"type":"response.completed","response":{"object":"response","id":"resp_1",
                       "status":"completed","output":[item],"model":body["model"],"created_at":1,"error":None}}]
            if not first:
                events.insert(0,{"type":"response.output_text.delta","delta":"Done.","output_index":0,
                                 "content_index":0,"item_id":"msg_1"})
        elif request.url.path.endswith("/messages"):
            block, delta = ((dict(type="tool_use",id="call_1",name="write_file",input={}),
                             dict(type="input_json_delta",partial_json=args)) if first else
                            (dict(type="text",text=""), dict(type="text_delta",text="Done.")))
            events = [dict(type="message_start",message=dict(id="msg_1",type="message",role="assistant",
                          content=[],model=body["model"],stop_reason=None,stop_sequence=None,
                          usage=dict(input_tokens=10,output_tokens=1))),
                      dict(type="content_block_start",index=0,content_block=block),
                      dict(type="content_block_delta",index=0,delta=delta),
                      dict(type="content_block_stop",index=0),
                      dict(type="message_delta",delta=dict(stop_reason="tool_use" if first else "end_turn",
                          stop_sequence=None),usage=dict(output_tokens=3)),
                      dict(type="message_stop")]
        else:
            delta = ({"role":"assistant","tool_calls":[{"index":0,"id":"call_1","type":"function",
                      "function":{"name":"write_file","arguments":args}}]} if first else
                     {"role":"assistant","content":"Done."})
            events = [{"id":"chatcmpl-test","model":body["model"],"created":1,"object":"chat.completion.chunk",
                       "choices":[{"index":0,"delta":d,"finish_reason":f}]}
                      for d,f in ((delta,None),({}, "tool_calls" if first else "stop"))]
        named = request.url.path.endswith("/messages")
        stream = "".join((f"event: {e['type']}\n" if named else "")+"data: "+json.dumps(e)+"\n\n" for e in events)
        if request.url.path.endswith("/chat/completions"):
            stream += "data: [DONE]\n\n"
        return httpx.Response(200,request=request,headers={"content-type":"text/event-stream"},content=stream)
    def level(body):
        toggle = (body.get("thinking") or {}).get("type")
        value = ((body.get("reasoning") or {}).get("effort") or body.get("reasoning_effort")
                 or (body.get("output_config") or {}).get("effort"))
        return "none" if toggle == "disabled" else value
    with patch.object(httpx.Client,"send",tasks):
        for i,(provider,model,start,base) in enumerate([
            ("OpenAI","gpt-6.2-sol","low",None),
            ("OpenAI","gpt-6-sol","none",None),
            ("OpenAI","gpt-6.1-terra","none",None),
            ("Claude","claude-sonnet-4-6","none","https://api.anthropic.com/v1"),
            ("DeepSeek","deepseek-flash","none","https://api.deepseek.com")]):
            sent.clear()
            worker.turn(dict(id=30+i,provider=provider,secret="fake-key",character="Yumi",model=model,
                method="key" if base else "account",route=dict(base=base,model=model) if base else None,
                thinking=start,history=[dict(role="user",text="Create sample.txt.")],private=True))
            assert [level(body) for body in sent] == [start,"medium"], (model,[
                {k:body.get(k) for k in ("thinking","reasoning","reasoning_effort","output_config")} for body in sent])
    # Hermes creates a new agent per turn. Ensure its routing scope survives.
    calls.clear()
    with patch.object(httpx.Client,"send",respond):
        for i, key in enumerate(["zw-chat-a", "zw-chat-a", "zw-chat-b"]):
            worker.turn(dict(id=17+i,provider="OpenAI",model="gpt-6.1-terra",secret="fake-key",character="Yumi",
                history=[dict(role="user",text="Hello")],cacheKey=key,private=False))
    keys = [body.get("prompt_cache_key") for body in calls]
    assert len(keys) == 3 and keys[0] and keys[0] == keys[1] and keys[1] != keys[2], keys
    # Characters keep their own memories, so Hermes must not offer its shared ones.
    tools = {tool["name"] for tool in calls[0]["tools"] if tool["type"] == "function"}
    assert "write_file" in tools and not tools & {"memory", "session_search"}, tools
    # The same prompt every turn is what lets providers reuse their cache.
    assert calls[0]["instructions"] == calls[1]["instructions"] == calls[2]["instructions"]
    assert calls[0]["tools"] == calls[1]["tools"]
    os.chdir(root)
