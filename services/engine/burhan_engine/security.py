"""API key check for engine endpoints. The SSRF guard joins this module in task T2.14."""

import hmac

from fastapi import Header, HTTPException, status

from burhan_engine.config import get_settings


def require_engine_key(x_engine_key: str = Header(default="")) -> None:
    expected = get_settings().engine_api_key
    # An unset key never grants access: the engine refuses instead of running open.
    if not expected or not hmac.compare_digest(x_engine_key, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid engine key.")
