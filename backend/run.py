"""Local dev launcher: `python run.py`.

On Windows, psycopg's async driver (used by the LangGraph checkpointer)
needs a SelectorEventLoop, and uvicorn would otherwise default to Proactor.
On Linux (Render) this simply runs uvicorn.
"""
import asyncio
import os
import sys

import uvicorn

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    if sys.platform == "win32":
        config = uvicorn.Config("app.main:app", host="127.0.0.1", port=port)
        server = uvicorn.Server(config)
        with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
            runner.run(server.serve())
    else:
        uvicorn.run("app.main:app", host="0.0.0.0", port=port, proxy_headers=True, forwarded_allow_ips="*")
