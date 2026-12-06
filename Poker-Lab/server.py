#!/usr/bin/env python3
"""Dependency-free, loopback-only static server for Poker-Lab."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'none'")
        super().end_headers()

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        if any(part.startswith('.') for part in path.split('/') if part):
            self.send_error(403, 'Hidden paths are not served')
            return None
        resolved = Path(self.translate_path(self.path)).resolve()
        if not resolved.is_relative_to(ROOT):
            self.send_error(403, 'Outside Poker-Lab')
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(403, 'Directory listing is disabled')
        return None


def main():
    parser = argparse.ArgumentParser(description='Poker-Lab 本地静态服务（仅 127.0.0.1）')
    parser.add_argument('--port', type=int, default=8765, help='端口，默认 8765；换端口会使用不同的浏览器数据空间')
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('端口需在 1024–65535 之间')
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, directory=str(ROOT)))
    except OSError as exc:
        parser.exit(1, f'启动失败：{exc}\n请关闭占用该端口的旧服务，或使用 --port 指定其他端口。\n')
    print(f'Poker-Lab V0.1 Alpha\n目录：{ROOT}\n地址：http://127.0.0.1:{args.port}\n按 Ctrl+C 停止服务。', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nPoker-Lab 服务已停止。', flush=True)
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
