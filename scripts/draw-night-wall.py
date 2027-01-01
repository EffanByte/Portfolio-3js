"""Draw the arcade menu background on an indexed pixel grid (Pillow)."""
from pathlib import Path
from random import Random
from math import sin, hypot
from PIL import Image, ImageDraw

W, H = 212, 258
colors = ["100f1b", "201e30", "323042", "434153", "575563", "737480",
          "93949c", "b5b9bc", "cbd3cf", "ebe8d8", "492333", "773345", "ae5057"]
image = Image.new("P", (W, H))
image.putpalette(bytes.fromhex("".join(colors)).ljust(768, bytes(1)))
draw = ImageDraw.Draw(image)
rng = Random(31)
pixels = image.load()
bayer = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))

def poly(c, *points):
    draw.polygon(points, fill=c)

def line(c, *points, width=1):
    draw.line(points, fill=c, width=width)

def rect(c, x, y, right, bottom):
    draw.rectangle((x, y, right, bottom), fill=c)

# Broken plaster. Ordered dithering gives the lamp-facing planes engraved tones.
for y in range(H):
    for x in range(W):
        falloff = hypot((x-153)/125, (y-87)/123)
        value = 6.85 - 2.3*falloff + .17*sin(x/12+y/9) + .12*sin(y/4+x/30)
        shade = max(1, min(6, int(value)))
        pixels[x,y] = shade + (value-shade > (bayer[y%4][x%4]+.5)/16)

# Inked pockets of rot, with broken, tapered ends falling from the damp corner.
for x in range(97):
    depth = max(0, 110 - x*1.37 + 11*sin(x/7) + 8*sin(x/2.6))
    for y in range(max(0, int(depth + 11))):
        edge = depth-y + rng.uniform(-4,4)
        grain = bayer[y%4][x%4]/16
        if edge > 6:
            pixels[x,y] = int(1.3 + sin(x/10-y/22)*.75 + grain)
        elif edge > -6 and grain < (edge+6)/12:
            pixels[x,y] = 2
    if x%4==1 and depth>3:
        line(2,(x,int(depth)-2),(x,int(depth)+rng.randrange(3,14)))
for _ in range(65):
    x,y = rng.randrange(4,209),rng.randrange(3,178)
    c = pixels[x,y]
    if c<4: continue
    n = rng.randrange(2,10)
    line(c-1,(x,y),(x+n//2,y),(x+n,y-2))
    if n>6: line(min(7,c+1),(x+1,y+1),(x+n//2,y+1))

# Split plaster. Each bright lip belongs to one edge of a dark, tapering fissure.
def fissure(points, depth):
    line(7,*[(x+1,y+2) for x,y in points])
    line(1,*points,width=depth)
fissure([(100,-1),(97,11),(100,21),(94,34),(96,41),(89,53),(89,58),
         (80,65),(78,77),(71,82),(72,91),(65,95),(65,108),(60,115)],2)
fissure([(94,34),(83,32),(77,24),(68,23),(64,19)],1)
fissure([(80,65),(86,68),(90,67),(99,77),(107,77),(114,84)],1)
fissure([(65,108),(57,110),(54,117),(48,119)],1)
fissure([(210,141),(203,146),(201,152),(194,153),(184,163),(182,172)],1)
# idek what fissure means I should stop asking Claude to make my websites for me but meh they're all products anyway so it doesn't matter

# Painted lower wall breaks into long chips above the skirting.
poly(2,(0,147),(212,158),(212,230),(0,224))
for x in range(W):
    y = int(147 + x*11/W)
    if x%17 not in (3,4,6): pixels[x,y]=5
    if rng.random()<.29:
        line(4,(x,y-1),(x,y+rng.randrange(1,5)))
for x in (19,64,111,159,202):
    y=149+int(x*.052)
    line(1,(x,y+4),(x-2,y+64)); line(3,(x+1,y+4),(x-1,y+63))
for _ in range(105):
    x,y=rng.randrange(W),rng.randrange(161,221)
    if rng.random()<.75: line(3,(x,y),(x+rng.randrange(1,7),y))
    else: line(1,(x,y),(x-1,y+5))

# A hard window-shaped shaft rakes the paneling and dies across the tile floor.
def patterned_plane(points, a, b):
    mask=Image.new("1",(W,H)); ImageDraw.Draw(mask).polygon(points,fill=1)
    for y in range(max(0,min(p[1] for p in points)),min(H,max(p[1] for p in points)+1)):
        for x in range(max(0,min(p[0] for p in points)), min(W,max(p[0] for p in points)+1)):
            if mask.getpixel((x,y)): pixels[x,y] = b if (x+2*y)%4==0 else a
patterned_plane([(131,133),(166,133),(106,221),(69,219)],4,3)
patterned_plane([(171,133),(193,131),(149,224),(115,222)],4,3)
poly(0,(0,213),(212,224),(212,258),(0,258))
line(5,(0,214),(211,225));line(2,(0,219),(211,230))
patterned_plane([(69,224),(105,226),(75,245),(14,241)],4,3)
patterned_plane([(113,227),(148,229),(137,251),(87,246)],4,3)
for x in range(-60,340,44):
    line(1,(x,224),(x*2-147,257))
line(1,(0,237),(211,252))

# Deep sill and inset night sky. Silhouettes stay clipped to the glass.
poly(3,(112,40),(194,31),(199,131),(124,144),(112,138))
poly(0,(111,36),(193,30),(196,127),(114,137))
poly(6,(111,36),(193,30),(191,33),(114,40))
poly(3,(114,40),(122,47),(123,125),(115,134))
poly(5,(122,47),(186,41),(187,119),(123,127))
sky=Image.new("P",(64,83),3); pen=ImageDraw.Draw(sky)
for y in range(83):
    for x in range(64):
        v=6.1-y*.047
        sky.putpixel((x,y),int(v)+(v%1>bayer[y%4][x%4]/16))
pen.ellipse((35,7,50,22),fill=8);pen.ellipse((30,4,46,19),fill=5)
# Bare branches seen across the glass.
for path,w in [
    ([(66,75),(53,61),(47,44),(36,35),(33,21)],3),
    ([(50,51),(55,40),(54,31),(60,22)],2),
    ([(42,40),(28,38),(22,29),(14,25)],2),
    ([(36,32),(40,24),(39,14)],1), ([(27,37),(18,40),(9,35)],1),
    ([(54,39),(47,28),(48,23)],1), ([(56,30),(62,32)],1)]:
    pen.line(path,fill=1,width=w)
pen.polygon([(0,55),(14,50),(18,53),(29,47),(38,50),(43,46),(64,45),(64,83),(0,83)],fill=2)
pen.polygon([(0,66),(4,62),(8,65),(21,55),(32,63),(34,59),(48,65),(59,58),(64,60),(64,83),(0,83)],fill=1)
for _ in range(38):
    x,y=rng.randrange(64),rng.randrange(80)
    pen.line((x,y,x-1,y+3),fill=6 if y<48 else 4)
for x in range(64):
    image.paste(sky.crop((x,0,x+1,83)),(123+x,45-x//10))
poly(0,(151,41),(155,41),(157,123),(152,124))
line(6,(156,42),(157,122))
poly(0,(121,80),(189,73),(190,78),(122,85))
line(6,(123,79),(187,73))
poly(1,(109,135),(195,124),(201,128),(117,140))
poly(6,(111,133),(195,122),(201,126),(116,137))
line(8,(116,137),(201,126))
for x in (123,126,133,173,181):
    y=138-(x-115)//8
    line(3,(x,y),(x-1,y+rng.randrange(4,14)))

# Distressed hand stamp; separate finger and palm pads leave gaps in the print.
stamp=Image.new("P",(33,48),0); ink=ImageDraw.Draw(stamp)
for a,b,w in [((6,19),(3,12),3),((10,14),(7,4),3),((15,12),(14,1),3),
              ((20,13),(21,4),3),((23,17),(26,9),2),((8,28),(2,23),3)]:
    ink.line([a,b],fill=11,width=w)
ink.polygon([(7,17),(11,16),(14,14),(18,15),(21,15),(24,19),(23,26),
             (20,31),(16,34),(12,31),(9,28)],fill=11)
ink.line([(10,23),(15,26),(18,26)],fill=10)
ink.line([(15,34),(17,43)],fill=10);ink.line([(20,31),(21,38)],fill=11)
for _ in range(135):
    x,y=rng.randrange(33),rng.randrange(40)
    if stamp.getpixel((x,y)): stamp.putpixel((x,y),rng.choice([0,0,10,12]))
for y in range(stamp.height):
    for x in range(stamp.width):
        pigment = stamp.getpixel((x,y))
        if pigment:
            pixels[76+x, 96+y] = pigment

# Foreground cast-iron pipe anchors the left silhouette. Bolted bands and valve.
poly(0,(0,0),(17,0),(17,177),(23,187),(23,258),(0,258))
rect(2,5,0,12,175); rect(3,9,0,10,170)
for y in (32,101,165):
    rect(0,1,y,19,y+6);rect(3,2,y,17,y+1);rect(2,3,y+3,16,y+4)
draw.ellipse((-12,119,22,154),outline=0,width=5)
draw.ellipse((-11,120,20,153),outline=3,width=2)
for end in [(3,120),(19,141),(-3,152)]: line(1,(4,136),end,width=3)
rect(0,1,134,7,140);rect(4,2,134,5,135)

output = Path(__file__).resolve().parents[1] / "public/arcade-assets/night-wall.png"
image.save(output, optimize=True)
