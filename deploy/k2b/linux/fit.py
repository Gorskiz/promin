"""Fit the kiosk to the X screen even when Chromium rounds its window size."""
import ctypes as c
import time

x = c.CDLL("libX11.so.6")
x.XOpenDisplay.restype = c.c_void_p
display = c.c_void_p(x.XOpenDisplay(None))
if not display:
    raise SystemExit("Cannot open kiosk display")
root = x.XDefaultRootWindow(display)
width = x.XDisplayWidth(display, 0)
height = x.XDisplayHeight(display, 0)


def fit():
    parent = c.c_ulong()
    children = c.POINTER(c.c_ulong)()
    count = c.c_uint()
    if not x.XQueryTree(display, root, c.byref(parent), c.byref(parent), c.byref(children), c.byref(count)):
        return False
    try:
        for i in range(count.value):
            window = children[i]
            values = [c.c_int() for _ in range(6)]
            if not x.XGetGeometry(display, window, c.byref(parent), *map(c.byref, values)):
                continue
            left, top, w, h, _, _ = [v.value for v in values]
            # X runs just the kiosk. Ignore small helper windows.
            if w >= width * 0.9 and h >= height * 0.9:
                if (left, top, w, h) != (0, 0, width, height):
                    x.XMoveResizeWindow(display, window, 0, 0, width, height)
                    x.XSync(display, False)
                return True
    finally:
        x.XFree(children)
    return False


for _ in range(120):
    if fit():
        break
    time.sleep(0.25)
else:
    raise SystemExit("Kiosk window did not appear")
