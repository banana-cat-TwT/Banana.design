# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""采集源集合。"""

from .base import BaseSource, SourceError
from .gateway import LiveSource
from .html_file import HtmlFileSource
from .mock import MockSource

__all__ = ["BaseSource", "SourceError", "LiveSource", "HtmlFileSource", "MockSource"]
