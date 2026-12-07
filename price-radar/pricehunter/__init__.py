# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""PriceRadar · 电商价格采集与对比工具。"""

from .models import PLATFORMS, VERSION

__version__ = VERSION
__all__ = ["PLATFORMS", "VERSION", "__version__"]
