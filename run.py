"""Launch CloudKitchen — Multi-Vendor Food Delivery, Catering & Admin Platform."""

import os
import uvicorn


def main() -> None:
    host = os.getenv("CLOUDKITCHEN_HOST", "127.0.0.1")
    port = int(os.getenv("CLOUDKITCHEN_PORT", "8020"))
    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        reload=True,
    )


if __name__ == "__main__":
    main()
