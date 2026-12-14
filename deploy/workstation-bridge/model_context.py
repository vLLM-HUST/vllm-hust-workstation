def mark_model(body, name):
    # Carry the route's public identity separately from earlier turns, without creating
    # a second system role (some chat templates reject it) or modifying stored history.
    key='messages' if 'messages' in body else 'input'
    messages=body.get(key)
    if not isinstance(messages,list) or not messages:return
    tail=messages[-1]
    if not isinstance(tail,dict) or tail.get('role')!='user':return
    value=tail.get('content')
    history=any(isinstance(m,dict) and m.get('role')=='assistant' for m in messages[:-1])
    if body.get("previous_response_id") or any(isinstance(m,dict) and m.get("role")=="tool" for m in messages):return
    msg='[本轮模型：'+name+'] '
    if history:msg+='沿用对话事实，但不要将历史助手的名称和开发者当作自己的。'
    msg+='如果用户问你是谁，只回答本轮模型全名，不要补充开发商或其他信息。\n【用户消息】\n'
    if not history:
        if isinstance(messages[0],dict) and messages[0].get('role')=='system' and isinstance(messages[0].get('content'),str):
            body[key]=[dict(messages[0],content=messages[0]['content']+'\n'+msg.splitlines()[0]),*messages[1:]]
        return
    if isinstance(value,str):
        content=msg+value
    elif isinstance(value,list) and value and isinstance(value[0],dict) and value[0].get('type') in ('text','input_text') and isinstance(value[0].get('text'),str):
        content=[dict(value[0],text=msg+value[0]['text']),*value[1:]]
    else:return
    body[key]=[*messages[:-1],dict(tail,content=content)]
