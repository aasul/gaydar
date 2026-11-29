#!/usr/bin/env python3
"""Redraw the desktop sprites with Pillow. The web build uses the checked-in PNGs."""
from pathlib import Path
from PIL import Image, ImageDraw

web = Path(__file__).resolve().parents[1] / "web"
ink, paper, pink = "#141414", "#f5f0e5", "#f67da8"
mint, amber, lilac = "#a6e8ab", "#ffdc82", "#bca0e8"

def sprite():
    img = Image.new("RGBA", (24, 24))
    return img, ImageDraw.Draw(img)

def rect(d, coords, fill=ink):
    d.rectangle(coords, fill=fill)

def radar(accent, fg):
    img, d = sprite()
    if accent:
        d.polygon([(8, 1), (15, 1), (15, 2), (18, 2), (18, 4), (21, 4),
                   (21, 7), (22, 7), (22, 17), (20, 17), (20, 20), (15, 20),
                   (15, 22), (8, 22), (8, 20), (3, 20), (3, 17), (1, 17),
                   (1, 7), (2, 7), (2, 4), (5, 4), (5, 2), (8, 2)], fill=ink)
        d.polygon([(8, 3), (15, 3), (15, 4), (18, 4), (18, 6), (20, 6),
                   (20, 8), (21, 8), (21, 16), (19, 16), (19, 18), (14, 18),
                   (14, 20), (9, 20), (9, 18), (4, 18), (4, 16), (3, 16),
                   (3, 8), (4, 8), (4, 6), (6, 6), (6, 4), (8, 4)], fill=accent)
    for box in [(8, 5, 15, 6), (6, 7, 8, 8), (15, 7, 17, 8),
                (5, 9, 6, 14), (17, 9, 18, 14), (8, 11, 9, 16),
                (14, 11, 15, 16), (10, 9, 13, 10), (10, 14, 13, 17)]:
        rect(d, box, fg)
    return img

def monitor(accent, graph):
    img, d = sprite()
    rect(d, (3, 2, 20, 20))
    rect(d, (1, 4, 22, 17))
    rect(d, (8, 20, 15, 21))
    rect(d, (6, 22, 17, 23))
    rect(d, (3, 4, 20, 17), accent)
    rect(d, (4, 5, 19, 15))
    rect(d, (5, 6, 18, 14), paper if not graph else "#243631")
    rect(d, (8, 22, 15, 22), accent)
    if graph:
        for x, y in enumerate([11,11,10,12,11,8,7,9,12,13,11,10]):
            rect(d, (6+x, y, 6+x, y+1), mint)
    else:
        for x in (6, 13):
            rect(d, (x, 8, x + 4, 12))
            rect(d, (x+1, 9, x+3, 11), paper)
            rect(d, (x+2, 10, x+2, 10))
        rect(d, (11, 9, 12, 9))
    return img

def terminal():
    img, d = sprite()
    rect(d, (3, 2, 20, 21))
    rect(d, (1, 4, 22, 19))
    rect(d, (3, 4, 20, 19), lilac)
    rect(d, (5, 6, 18, 17))
    for x, y in [(7, 9), (8, 10), (9, 11), (8, 12), (7, 13)]:
        rect(d, (x, y, x + 1, y), mint)
    rect(d, (11, 13, 16, 14), mint)
    return img

def doc(manual=False):
    img, d = sprite()
    d.polygon([(4, 1), (14, 1), (14, 3), (16, 3), (16, 5), (18, 5),
               (18, 7), (20, 7), (20, 22), (4, 22)], fill=ink)
    d.polygon([(6, 3), (12, 3), (12, 9), (18, 9), (18, 20), (6, 20)],
              fill=lilac if manual else paper)
    d.polygon([(14, 4), (17, 7), (14, 7)], fill=amber)
    rect(d, (8, 10, 12, 10))
    rect(d, (8, 13, 15, 13))
    rect(d, (8, 16, 13, 16))
    return img

def heart():
    img, d = sprite()
    rows = ("................",
            "..###....###....",
            ".#ppp#..#ppp#...",
            "#ppppp##ppppp#..",
            "#pppppppppppp#..",
            "#pppppppppppp#..",
            ".#pppppppppp#...",
            "..#pppppppp#....",
            "...#pppppp#.....",
            "....#pppp#......",
            ".....#pp#.......",
            "......##........")
    for y, row in enumerate(rows, 5):
        for x, p in enumerate(row, 5):
            if p != ".":
                d.point((x, y), fill=pink if p == "p" else ink)
    return img.crop((5, 5, 19, 17)).resize((24, 21), Image.Resampling.NEAREST)

def menu():
    img, d = sprite()
    for y in (5, 10, 15):
        for x in (5, 10, 15):
            rect(d, (x, y, x + 3, y + 3))
    return img

sprites = [radar(pink, ink), monitor(amber, False), terminal(), doc(), doc(True),
           monitor(mint, True), heart(), radar(None, mint), radar(None, ink), menu()]
sheet = Image.new("RGBA", (24 * len(sprites), 24))
for i, img in enumerate(sprites):
    sheet.paste(img, (24 * i, (24 - img.height) // 2))
sheet.save(web / "icons.png")
sprites[0].save(web / "favicon.png")

glyphs = {
    "g": ("         ","         ","         ","         "," ████████","█████████",
          "███   ███","███   ███","███   ███","█████████"," ████████","      ███",
          "███   ███","████████ "," ██████  "),
    "a": ("         ","         ","         ","         "," ██████  ","████████ ",
          "      ███"," ████████","█████████","███   ███","███   ███","█████████",
          " ████████","         ","         "),
    "y": ("         ","         ","         ","         ","███   ███","███   ███",
          "███   ███","███   ███","███   ███","█████████"," ████████","      ███",
          "███   ███","████████ "," ██████  "),
    "d": ("      ███","      ███","      ███","      ███"," ████████","█████████",
          "███   ███","███   ███","███   ███","███   ███","███   ███","█████████",
          " ████████","         ","         "),
    "r": ("        ","        ","        ","        ","███ ███ ","████████",
          "████████","████    ","███     ","███     ","███     ","███     ",
          "███     ","        ","        "),
    ".": ("   ","   ","   ","   ","   ","   ","   ","   ","   ","   ","███","███","███","   ","   "),
}
word = "gaydar."
width = sum(len(glyphs[c][0]) + 1 for c in word) - 1
img = Image.new("RGBA", (width, 15))
for y in range(15):
    x = 0
    for c in word:
        for pixel in glyphs[c][y]:
            if pixel != " ":
                img.putpixel((x, y), (246, 125, 168, 255) if c == "." else (20, 20, 20, 255))
            x += 1
        x += 1
img.save(web / "wordmark.png")
