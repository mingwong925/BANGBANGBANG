"""Generate the web game's original 3D set in an empty Blender file."""
import math
import random
from pathlib import Path

import bpy
from mathutils import Vector

out = Path(__file__).parent / "assets" / "models" / "sundown"
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(17)
pi, sin, cos = math.pi, math.sin, math.cos
groups = {}


def paint(name, color, rough=.72, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    mat.diffuse_color = [(int(color[i:i+2], 16)/255)**2.2 for i in (0, 2, 4)] + [1]
    bsdf.inputs["Base Color"].default_value = mat.diffuse_color
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return mat


def group(name, location=(0, 0, 0)):
    global root
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    root.location = location
    groups[name] = []
    return root


def part(name, verts, faces, mat, loc, bevel=0, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    obj.location = loc
    groups[root.name].append(obj)
    if smooth:
        for poly in data.polygons:
            poly.use_smooth = True
    if bevel:
        mod = obj.modifiers.new("Soft edge", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.harden_normals = True
        obj.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return obj


def box(mat, loc, size, bevel=0):
    x, y, z = (v/2 for v in size)
    points = [(a*x, b*y, c*z) for c in (-1, 1) for a, b in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    return part("Block", points, [(3,2,1,0),(4,5,6,7)] + [
        (i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)], mat, loc, bevel)


def lathe(mat, loc, rings, n=40, warp=None, smooth=True):
    points, faces = [], []
    for j, (r, z) in enumerate(rings):
        for i in range(n):
            a = i*2*pi/n
            x, y = r*cos(a), r*sin(a)
            points.append(warp(x,y,z) if warp else (x,y,z))
            k, m = j*n+i, j*n+(i+1)%n
            if j:
                faces.append((k-n,m-n,m,k))
    faces += [tuple(reversed(range(n))), tuple(range(len(points)-n,len(points)))]
    return part("Turned", points, faces, mat, loc, smooth=smooth)


def drum(mat, loc, r, h, n=32):
    d = min(r*.12,h*.18)
    return lathe(mat, loc, [(r-d,-h/2),(r,-h/2+d),(r,h/2-d),(r-d,h/2)], n)


def oval(mat, loc, size, power=1, n=32):
    def curve(v):
        return math.copysign(abs(v)**power, v)
    profile = [(curve(cos(i*pi/24)),curve(sin(i*pi/24))) for i in range(-12,13)]
    obj = lathe(mat, loc, profile, n)
    obj.scale = size
    return obj


def beam(mat, start, end, width):
    a, b = Vector(start), Vector(end)
    obj = box(mat, (a+b)/2, (width,width,(a-b).length))
    obj.rotation_euler = (b-a).to_track_quat("Z","Y").to_euler()


def star(loc, r, depth=.036, relief=.039):
    pts = [(sin(i*pi/5)*r*(.53 if i%2 else 1),y,cos(i*pi/5)*r*(.53 if i%2 else 1))
           for y in (0,-depth) for i in range(10)]
    pts.append((0,-depth-relief,0))
    faces = [(i,(i+1)%10,(i+1)%10+10,i+10) for i in range(10)]
    faces += [(i+10,20,(i+1)%10+10) for i in range(10)]
    return part("Deputy",pts,faces,gold,loc,.007)


ivory = paint("Marshmallow","ede7f1",.85)
eye = paint("Espresso","2b1e27",.38)
leather = paint("Leather","79422d")
cream = paint("Suede","f5d2a3")
band = paint("Belt","51281e")
gold = paint("Brass","ffbe55",.34,.42)
oak = paint("Oak","ac6135")
walnut = paint("Walnut","70381f")
felt = paint("Felt","285c48")
line = paint("Stitch","839061")
steel = paint("Steel","a49ca1",1)
iron = paint("Iron","59515c",1)
black = paint("Recess","140f18",1)
grip = paint("Rosewood","854327",1)
trim = paint("Grip edge","532919",1)

for side, name, cloth in [(-1,"Scout",leather),(1,"Ace",cream)]:
    yaw = -side*pi/3
    group(name+"Hat",(-3.32*sin(yaw),3.32*cos(yaw),0)).rotation_euler.z = yaw
    def brim(u,v,z):
        return u,v*.78,z+.31*u**4+.05*cos(v*5)+.05*sin(u*5)
    hat = lathe(cloth,(0,0,2.91),[(.05,-.05),(.69,-.054),(.92,-.06),(1,-.04),
                (1.023,0),(1.01,.048),(.963,.065),(.73,.049),(.06,.042)],72,brim)
    hat.rotation_euler.y = side*.065
    lathe(cloth,(0,0,2.91),[(.65,0),(.69,.08),(.66,.22),(.56,.55),(.51,.64),
          (.443,.682),(.32,.651),(.19,.58),(.03,.55)],64,
          lambda u,v,z:(u,v*.91,z+u*u*z*.43+.042*sin(6*u)))
    lathe(band,(0,0,2.91),[(.697,.064),(.707,.087),(.678,.226),(.657,.234)],64,
          lambda u,v,z:(u,v*.91,z+.046*u))
    if side < 0:
        star((.075,-.639,3.17),.193)
    else:
        oval(oak,(.61,-.26,3.32),(.094,.033,.335)).rotation_euler.y = .55
        beam(walnut,(.44,-.302,3.04),(.77,-.302,3.58),.013)
    seat = group(name+"Seat",(-3.64*sin(yaw),3.64*cos(yaw),-.65))
    seat.rotation_euler.z = yaw
    seat.scale = (.78,.8,.9)
    box(walnut,(0,0,.855),(1.53,1.28,.21),.065)
    box(leather,(0,0,1),(1.44,1.14,.16),.07)
    for s in (-1,1):
        for t in (-1,1):
            h = 1.82 if t>0 else .91
            box(walnut,(s*.705,t*.55,(h-.078)/2),(.148,.17,h+.078),.035)
        box(oak,(s*.705,0,.35),(.085,1.1,.1),.02)
    for j in range(-2,3):
        box(oak,(j*.24,.55,1.34),(.128,.1,.72),.025)
    box(oak,(0,.55,1.72),(1.55,.17,.24),.05)

group("CardTable").scale = (.78,.78,1)
lathe(walnut,(0,0,0),[(3.09,1.01),(3.21,1.06),(3.22,1.14),(3.2,1.21),(3.13,1.256),(.1,1.25)],112)
drum(oak,(0,0,1.225),3.19,.082,112)
drum(felt,(0,0,1.264),2.91,.032,112)
for r, mat, w in [(2.92,gold,.015),(2.71,line,.012)]:
    lathe(mat,(0,0,1.28),[(r+w,-.005),(r+w,.003),(r-w,.003),(r-w,-.005)],112)
for j in range(18):
    a = j*pi/9
    oval(gold,(3.058*cos(a),3.058*sin(a),1.265),(.053,.053,.032),n=16)
lathe(walnut,(0,0,0),[(.83,-.62),(.83,-.42),(.72,-.3),(.66,.45),(.9,.73),(1.02,.86)],16,smooth=False)
for j in range(16):
    a = j*pi/8
    box(oak,(.687*cos(a),.687*sin(a),.07),(.055,.203,.84),.018).rotation_euler.z = a
    oval(gold,(.8*cos(a),.8*sin(a),-.3),(.045,.045,.045),n=12)
drum(gold,(0,0,-.3),.79,.16)
drum(walnut,(0,0,.87),1.04,.32)
for j in range(4):
    a = pi/4+j*pi/2
    box(oak,(1.04*cos(a),1.04*sin(a),-.51),(1.54,.47,.34),.066).rotation_euler.z = a
    box(walnut,(1.58*cos(a),1.58*sin(a),-.655),(.46,.49,.13),.03).rotation_euler.z = a

frame = group("SixShooter")
def axle(mat,x,z,r,length):
    obj = drum(mat,(x,0,z),r,length,48)
    obj.rotation_euler.y = pi/2
    return obj

# The muzzle lip turns inward to a recessed, dark bore.
lip = lathe(steel,(-1.09,0,.133),[(.116,.09),(.116,.018),(.126,0),(.165,0),
            (.178,.025),(.178,.74),(.171,.78)],64)
lip.rotation_euler.y = pi/2
axle(black,-1.064,.133,.119,.033)
axle(iron,-.405,.133,.187,.044)
axle(steel,-.655,-.109,.093,.485)
axle(iron,-.905,-.109,.072,.035)
box(steel,(-.924,0,.343),(.158,.077,.108),.028)
box(steel,(0,0,.27),(.8,.247,.096),.032)
box(steel,(0,0,-.257),(.822,.225,.09),.038)
for s in (-1,1):
    box(steel,(s*.329,0,.015),(.132,.287,.596),.046)
box(iron,(.432,0,.094),(.154,.16,.31),.046).rotation_euler.y = -.31
box(steel,(.473,0,.228),(.222,.131,.096),.034).rotation_euler.y = -.52
box(iron,(.431,0,-.199),(.29,.23,.295),.067).rotation_euler.y = -.45
for j in range(20):
    a,b = j*pi/20,(j+1)*pi/20
    beam(steel,(.062-.262*cos(a),0,-.268-.247*sin(a)),
         (.062-.262*cos(b),0,-.268-.247*sin(b)),.064)
box(iron,(.066,0,-.343),(.074,.085,.197),.03).rotation_euler.y = .36
for mat,w,d in [(trim,1,1),(grip,.93,1.1)]:
    lathe(mat,(0,0,0),[(.231,-.891),(.281,-.85),(.273,-.747),(.249,-.523),
          (.223,-.314),(.191,-.207),(.138,-.147),(.05,-.126)],40,
          lambda x,y,z:(.417-.37*z-.17*z*z+x*w,y*.6*d,z))
for s in (-1,1):
    oval(iron,(.487,s*.135,-.309),(.04,.013,.04),n=16)
    # Sink the open back beneath the curved wood, including the outer points.
    star((.585,s*.085,-.568),.153,depth=.095,relief=.025).rotation_euler.z = pi if s>0 else 0
cylinder = group("Cylinder")
cylinder.parent = frame
axle(iron,0,0,.229,.49)
axle(steel,0,0,.236,.423)
for j in range(6):
    a = pi/2+j*pi/3
    box(iron,(0,.231*cos(a),.231*sin(a)),(.287,.028,.104),.013).rotation_euler.x = a
    for radius, x, mat in [(.061,.246,steel),(.052,.25,black)]:
        bore = axle(mat,x,.133*sin(a),radius,.008)
        bore.location.y = .133*cos(a)
axle(steel,.253,0,.045,.021)

group("Frontier").scale = (1,.99,.84)
dust = paint("Dust","edb879")
glass = paint("Glass","332735")
red = paint("Barn","9c4431")
pine = paint("Pine","628143")
shale = paint("Mesa","c26b47")
planks = [paint("Timber"+str(i),c) for i,c in enumerate(["a75732","bf7949","984f2d","cc8954","87472a"])]
box(dust,(0,10,-.08),(140,135,.16))
for side in (-1,1):
    for i in range(6):
        y = 10+i*6.35
        x = side*(3.75+.24*(i%2))
        h = random.uniform(4.8,6.8)
        wall = random.choice([red,oak,walnut])
        box(wall,(x+side*2.52,y,h/2),(5,6,h))
        for j in range(17):
            box(random.choice(planks),(x,y-2.83+j*.354,h/2),(.12,.342,h))
        for z in (.29,3.0,h):
            box(walnut,(x-side*.51,y,z),(2,6.22,.18))
            box(oak,(x-side*1.52,y,z+.07),(.16,6.25,.12))
        for j in (-1,0,1):
            box(walnut,(x-side*1.32,y+j*2.85,1.67),(.155,.155,2.74))
            for z in (1.51,4.16):
                box(cream,(x-side*.081,y+j*1.92,z),(.12,1.19,1.68))
                box(glass,(x-side*.16,y+j*1.92,z),(.082,1.04,1.54))
                box(walnut,(x-side*.23,y+j*1.92,z),(.06,.07,1.54))
                box(walnut,(x-side*.23,y+j*1.92,z),(.06,1.04,.07))
        for j in range(16):
            box(oak,(x-side*1.37,y-2.84+j*.38,3.46),(.063,.065,.88))
        box(walnut,(x-side*1.37,y,3.92),(.15,6.19,.124))
        box(walnut,(x-side*.26,y,2.23),(.42,1.51,2.31))
        box(band,(x-side*.51,y,1.34),(.13,1.24,2.04))
        for j in (-1,1):
            bx, by = x-side*1.77,y+2.18*j
            lathe(oak,(bx,by,0),[(.29,0),(.36,.42),(.29,.86)],16,smooth=False)
            for z in (.12,.69):
                drum(iron,(bx,by,z),.333,.049,16)
        if i == 0:
            sign = "SALOON" if side>0 else "HOTEL"
            for j in range(17):
                box(random.choice(planks),(side*6.26,6.97,.16+j*.302),(5.05,.13,.291))
            for j in (4.55,6.28,8.0):
                for z in (1.55,3.88):
                    box(walnut,(side*j,6.85,z),(1.31,.18,1.85))
                    box(glass,(side*j,6.74,z),(1.03,.1,1.58))
                    box(oak,(side*j,6.66,z),(.07,.08,1.59))
                    box(oak,(side*j,6.66,z),(1.08,.09,.086))
                box(walnut,(side*j,5.81,1.35),(.18,.18,2.7))
                for dy in (0,.75):
                    lathe(oak,(side*j,4.8+dy,0),[(.34,0),(.4,.53),(.34,1.04)],16,smooth=False)
                    for dz in (.19,.81):
                        drum(iron,(side*j,4.8+dy,dz),.389,.063)
            for z in (.24,2.78,5.29):
                box(walnut,(side*5.6,6.24,z),(6.6,1.7,.19))
            loc = (side*3.49,5.88,4.62)
            angle = -side*.49
            for mat,w,d,height in [(walnut,4,.28,1.34),(cream,3.83,.3,1.13)]:
                box(mat,loc,(w,d,height),.032).rotation_euler.z = angle
            font = bpy.data.curves.new(sign,"FONT")
            font.body, font.size, font.extrude = sign,.79,.023
            font.align_x = font.align_y = "CENTER"
            font.materials.append(band)
            text = bpy.data.objects.new(sign,font)
            bpy.context.collection.objects.link(text)
            text.location = (loc[0]+.165*sin(angle),loc[1]-.165*cos(angle),loc[2])
            text.rotation_euler = (pi/2,0,angle)
            text.parent = root
            groups[root.name].append(text)
    for i in range(3):
        x,y = side*1.92,5.41+i*11
        drum(pine,(x,y,.99),.134,1.98)
        oval(pine,(x,y,1.98),(.134,.134,.145))
        for s in (-1,1):
            box(pine,(x+s*.16,y,1+s*.16),(.44,.195,.19),.08)
            drum(pine,(x+s*.32,y,1.27+s*.16),.099,.6)
    for y in (10,22,34):
        drum(walnut,(side*2.13,y,2.76),.082,5.52)
        box(walnut,(side*2.13,y,5.22),(.89,.113,.107))
        if side == 1:
            for k in range(12):
                def wire(t):
                    return (2.13*t,y,4.72+.58*t*t)
                beam(iron,wire(k/6-1),wire((k+1)/6-1),.018)
for i in range(180):
    x,y = random.choice([-1,1])*random.uniform(1.53,4.2),random.uniform(4,33)
    box(random.choice([oak,cream,shale]),(x,y,.029),(.12,.17,.087)).rotation_euler.z = y
for i in range(-10,11):
    box(shale,(i*3.4,48,0),(4,6,random.uniform(6,15)),.69)
group("WaterTank",(0,4,0)).scale = (1,1,.79)
for s in (-1,1):
    for t in (-1,1):
        beam(walnut,(1.32+s*.89,15+t*.87,0),(1.32+s*.63,15+t*.62,5.51),.138)
    for z in (.4,2.79):
        beam(oak,(1.32+s*.79,14.28,z),(1.32-s*.72,14.28,z+2.41),.089)
drum(walnut,(1.32,15,5.41),1.19,.19)
drum(oak,(1.32,15,6.26),1,1.66)
for z in (5.61,6.06,6.98):
    drum(iron,(1.32,15,z),1.019,.055)
lathe(red,(1.32,15,7.09),[(1.19,0),(.07,.62)],24,smooth=False)
group("Clouds")
for x,z in ((-8,12),(7,11),(-1,9)):
    for j in (-1,0,1):
        oval(ivory,(x+j*1.54,34,z), (2.56,1.24,1.63-abs(j)*.69),n=16)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out.with_suffix(".blend")))
# Batch static meshes by parent for the web export only.
for name, members in groups.items():
    if name in {"Frontier", "WaterTank", "Clouds"}:
        for obj in members:
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
        continue
    bpy.ops.object.select_all(action="DESELECT")
    for member in members:
        member.select_set(True)
    bpy.context.view_layer.objects.active = members[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=str(out.with_suffix(".glb")),export_format="GLB")
