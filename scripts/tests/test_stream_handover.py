import asyncio
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest

GATE=Path(__file__).resolve().parents[2]/"deploy/auto/worker/control/gate.py"


@unittest.skipUnless(os.name=="posix", "Linux traffic gate")
class StreamHandover(unittest.IsolatedAsyncioTestCase):
    async def test_inflight_stream_and_recovery(self):
        g=runpy.run_path(str(GATE))
        td=tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        root=Path(td.name)
        state=root/"state.json"
        g["mutate"].__globals__.update(base=root,state=state)
        release=asyncio.Event()

        async def serve(reader,writer):
            await reader.readline()
            label=str(writer.get_extra_info("sockname")[1]).encode()
            writer.write(b"data: "+label+b"\n\n")
            await writer.drain()
            await release.wait()
            writer.write(b"data: [DONE]\n\n")
            await writer.drain()
            writer.close()
            await writer.wait_closed()

        async def bind(handler):
            server=await asyncio.start_server(handler,"127.0.0.1",0)
            self.addAsyncCleanup(server.wait_closed)
            self.addCleanup(server.close)
            return server.sockets[0].getsockname()[1]

        a,b,front=await bind(serve),await bind(serve),await bind(g["accept"])
        before=dict(port=a,sha="a"*40,router=dict(port=18186))
        after=dict(port=b,sha="b"*40,router=dict(port=18196))
        state.write_text(json.dumps(dict(active=before,previous=None,until=0,bad=None)))

        async def connect(port):
            r,w=await asyncio.open_connection("127.0.0.1",front)
            w.write(b"test\n")
            await w.drain()
            data=await asyncio.wait_for(r.readuntil(b"\n\n"),3)
            self.assertEqual(data,b"data: "+str(port).encode()+b"\n\n")
            return r,w

        r1,w1=await connect(a)
        # Ephemeral test ports only. Exercise the production CAS with real slot
        # identifiers, translating the staged Web target to a local test socket.
        virtual=dict(after,port=3019 if a!=3019 else 3018)
        original=g["current"]
        def translated():
            item=original()
            if item["active"]==virtual:
                item["active"]=after
            return item
        g["accept"].__globals__["current"]=translated
        g["mutate"]("stage",before,virtual)
        r2,w2=await connect(b)
        self.assertEqual(original()["active"]["router"],after["router"])
        g["accept"].__globals__["current"]=original
        g["mutate"]("rollback",virtual)
        self.assertEqual(original()["bad"],after["sha"])
        self.assertEqual(original()["active"],before)
        r3,w3=await connect(a)
        release.set()
        for r,w in ((r1,w1),(r2,w2),(r3,w3)):
            self.assertEqual(await asyncio.wait_for(r.readuntil(b"\n\n"),3),b"data: [DONE]\n\n")
            w.close()
            await w.wait_closed()

    async def test_interrupted_controller_expires_pair_and_quarantines_revision(self):
        g=runpy.run_path(str(GATE))
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            state=root/"state.json"
            g["mutate"].__globals__.update(base=root,state=state)
            old=dict(port=3017,sha="a"*40,router=dict(port=18186))
            new=dict(port=3018,sha="b"*40,router=dict(port=18196))
            state.write_text(json.dumps(dict(active=new,previous=old,until=1,bad=None)))
            watch=asyncio.create_task(g["watchdog"]())
            try:
                await asyncio.sleep(0)
                record=g["current"]()
                self.assertEqual(record["active"],old)
                self.assertEqual(record["bad"],new["sha"])
                self.assertFalse(record["until"])
                with self.assertRaises(RuntimeError):
                    g["mutate"]("accept",new)
            finally:
                watch.cancel()
                await asyncio.gather(watch,return_exceptions=True)
