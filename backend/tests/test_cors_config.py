"""Unit tests for LAN and extension CORS origin configuration."""

import re

import pytest

from app.config import Settings


@pytest.mark.parametrize(
    "origin",
    [
        "chrome-extension://abcdefghijklmnop",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://[::1]:5173",
        "http://192.168.1.50:5173",
        "https://192.168.0.10",
        "http://10.0.0.5:5173",
        "http://172.16.0.2:5173",
        "http://172.31.255.254:8000",
        "http://kandid-server.local:5173",
    ],
)
def test_cors_origin_regex_allows_lan_and_extension_origins(origin: str) -> None:
    """When CORS_ALLOW_LAN is enabled, private LAN, localhost, .local, and extensions match."""
    cfg = Settings(CORS_ALLOW_LAN=True)
    assert re.match(cfg.cors_origin_regex, origin) is not None


@pytest.mark.parametrize(
    "origin",
    [
        "https://evil.example.com",
        "http://192.168.1.50.evil.com",
        "http://172.15.0.1:5173",
        "http://172.32.0.1:5173",
        "http://8.8.8.8:5173",
        "http://evil.local.example.com",
    ],
)
def test_cors_origin_regex_rejects_public_origins(origin: str) -> None:
    """Public internet origins must not match the LAN regex."""
    cfg = Settings(CORS_ALLOW_LAN=True)
    assert re.match(cfg.cors_origin_regex, origin) is None


def test_cors_origin_regex_strict_when_lan_disabled() -> None:
    """When CORS_ALLOW_LAN is False, only chrome-extension origins match the regex."""
    cfg = Settings(CORS_ALLOW_LAN=False)
    assert re.match(cfg.cors_origin_regex, "chrome-extension://abcdefghijklmnop") is not None
    assert re.match(cfg.cors_origin_regex, "http://192.168.1.50:5173") is None
