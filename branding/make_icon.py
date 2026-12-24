# Snowplow Night's icon: an orange plow pushing snow under a night sky with a star.
import cairosvg

BG = "#16233D"

def art(scale=1.0, mono=False, scene=True, fg=True):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    p = []
    if scene and not mono:
        for (x, y, r) in [(200, 210, 10), (330, 140, 7), (780, 180, 9), (880, 300, 6), (640, 110, 6), (150, 380, 6)]:
            p.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#F2F5FB"/>')
        p.append(f'<path d="M0 760 Q512 690 1024 760 V1024 H0 Z" fill="#DDE5F0"/>')
    if not fg:
        return "".join(p)
    body = "#ffffff" if mono else "#F07C1B"
    p.append(f'<rect x="{X(300)}" y="{X(520)}" width="{W(380)}" height="{W(190)}" rx="{W(34)}" fill="{body}"/>')
    p.append(f'<rect x="{X(420)}" y="{X(390)}" width="{W(210)}" height="{W(170)}" rx="{W(26)}" fill="{body}"/>')
    if not mono:
        p.append(f'<rect x="{X(455)}" y="{X(420)}" width="{W(140)}" height="{W(90)}" rx="{W(12)}" fill="#9CC4E8"/>')
        p.append(f'<rect x="{X(500)}" y="{X(350)}" width="{W(50)}" height="{W(44)}" rx="{W(10)}" fill="#F5A623"/>')
    wheel = "#ffffff" if mono else "#16233D"
    p.append(f'<circle cx="{X(380)}" cy="{X(720)}" r="{W(62)}" fill="{wheel}"/><circle cx="{X(600)}" cy="{X(720)}" r="{W(62)}" fill="{wheel}"/>')
    blade = "#ffffff" if mono else "#F5C45C"
    p.append(f'<path d="M{X(690)} {X(500)} L{X(860)} {X(450)} L{X(880)} {X(770)} L{X(690)} {X(730)} Z" fill="{blade}"/>')
    if not mono:
        p.append(f'<circle cx="{X(900)}" cy="{X(700)}" r="{W(40)}" fill="#FFFFFF"/><circle cx="{X(945)}" cy="{X(640)}" r="{W(26)}" fill="#FFFFFF"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

shift = lambda b: f'<g transform="translate(-20 80)">{b}</g>'
files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(shift(art(0.64, scene=False))), "icon-bg.svg": svg(art(1.0, fg=False), BG), "icon-mono.svg": svg(art(0.64, mono=True, scene=False))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
