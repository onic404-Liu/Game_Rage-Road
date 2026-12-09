# Blender 4.0 Authoring, .GLB Export & Cycles Render Script
# Model: 《靜默鐘擺・贖罪雙履帶》 (The Deafening Pendulum) — Game_Rage-Road
# Coordinate convention in Blender: -Y = Front (+Z glTF), +Y = Rear (-Z glTF), +Z = Up (+Y glTF), +X = Left Wing, -X = Right Wing

import math
import os
import sys
import time
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

OUT_DIR = "/home/antigravity/onic404-Liu/Game_Rage-Road/showcase/blender"
RENDER_DIR = os.path.join(OUT_DIR, "renders")
TMP_JPG_DIR = "/tmp/pendulum_build/cycles_jpg"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(TMP_JPG_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. Scene Reset & Collection Setup
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_collection(name, parent=None):
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# 2. Procedural NumPy PBR Texture Generator + Blender Image Packing
# ---------------------------------------------------------------------------
def _sobel_normal_rgba(height_2d, strength=2.6):
    # Wrap-around Sobel filter over [0, 1] height field
    tl = np.roll(np.roll(height_2d, 1, axis=0), 1, axis=1)
    t = np.roll(height_2d, 1, axis=0)
    tr = np.roll(np.roll(height_2d, 1, axis=0), -1, axis=1)
    l = np.roll(height_2d, 1, axis=1)
    r = np.roll(height_2d, -1, axis=1)
    bl = np.roll(np.roll(height_2d, -1, axis=0), 1, axis=1)
    b = np.roll(height_2d, -1, axis=0)
    br = np.roll(np.roll(height_2d, -1, axis=0), -1, axis=1)

    dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl)
    dy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr)
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(height_2d)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgba = np.ones((height_2d.shape[0], height_2d.shape[1], 4), dtype=np.float32)
    rgba[..., 0] = (nx * inv) * 0.5 + 0.5
    rgba[..., 1] = (ny * inv) * 0.5 + 0.5
    rgba[..., 2] = (nz * inv) * 0.5 + 0.5
    return rgba


def _pack_rgba_image(name, rgba, colorspace="sRGB"):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    img.colorspace_settings.name = colorspace
    # Flip vertically for Blender bottom-left image origin
    flipped = np.ascontiguousarray(rgba[::-1, :, :], dtype=np.float32)
    img.pixels.foreach_set(flipped.ravel())
    img.update()
    img.pack()
    return img


def generate_pbr_texture_sets():
    rng = np.random.default_rng(420197)
    N = 512
    yy, xx = np.mgrid[0:N, 0:N]

    # --- Set 1: DarkIronArmor (512x512) ---
    albedo = np.zeros((N, N, 4), dtype=np.float32)
    albedo[..., :3] = np.array([0.22, 0.245, 0.33], dtype=np.float32)
    albedo[..., 3] = 1.0
    rough = np.full((N, N), 0.48, dtype=np.float32)
    height = np.full((N, N), 0.50, dtype=np.float32)

    # Quadrant armor plate tonal shifts
    q_mask = ((xx // 256) + (yy // 256)) % 2 == 0
    albedo[q_mask, :3] *= 1.12
    albedo[~q_mask, :3] *= 0.88
    rough[q_mask] = 0.43
    rough[~q_mask] = 0.56

    # Seam grooves at 128/256/384
    for pos in (128, 256, 384):
        seam_y = np.abs(yy - pos) <= 2
        seam_x = np.abs(xx - pos) <= 2
        seam = seam_y | seam_x
        albedo[seam, :3] *= 0.42
        height[seam] = 0.16
        rough[seam] = 0.72

    # Rivet grid along seams
    for rx in range(20, N, 32):
        for ry in (14, 114, 142, 242, 270, 370, 398, 498):
            d2 = (xx - rx) ** 2 + (yy - ry) ** 2
            m = d2 <= 11
            albedo[m, :3] = np.array([0.36, 0.40, 0.49], dtype=np.float32)
            height[m] = 0.86
            rough[m] = 0.32

    # Fine diagonal scratches & brushed grain
    noise = rng.normal(0.0, 0.025, (N, N)).astype(np.float32)
    albedo[..., :3] = np.clip(albedo[..., :3] + noise[..., None], 0.04, 0.95)
    height = np.clip(height + noise * 0.6, 0.0, 1.0)
    for _ in range(180):
        x0 = int(rng.integers(0, N))
        y0 = int(rng.integers(0, N))
        length = int(rng.integers(10, 42))
        ang = float(rng.uniform(-0.4, 0.4))
        for s in range(length):
            sx = (x0 + int(math.cos(ang) * s)) % N
            sy = (y0 + int(math.sin(ang) * s)) % N
            albedo[sy, sx, :3] = np.array([0.52, 0.56, 0.66], dtype=np.float32)
            height[sy, sx] = 0.28
            rough[sy, sx] = 0.28

    # Lower salt-dust gradient
    salt_t = np.clip((yy - N * 0.70) / (N * 0.30), 0.0, 1.0)[..., None]
    salt_col = np.array([0.65, 0.76, 0.84], dtype=np.float32)
    albedo[..., :3] = albedo[..., :3] * (1.0 - salt_t * 0.22) + salt_col * (salt_t * 0.22)
    rough = np.clip(rough + salt_t[..., 0] * 0.28, 0.2, 0.92)

    armor_r_rgba = np.ones((N, N, 4), dtype=np.float32)
    armor_r_rgba[..., :3] = rough[..., None]
    armor_imgs = (
        _pack_rgba_image("Armor_Albedo", albedo, "sRGB"),
        _pack_rgba_image("Armor_Rough", armor_r_rgba, "Non-Color"),
        _pack_rgba_image("Armor_Normal", _sobel_normal_rgba(height, 2.5), "Non-Color"),
    )

    # --- Set 2: CastBellBronze (512x512) ---
    b_alb = np.zeros((N, N, 4), dtype=np.float32)
    b_alb[..., :3] = np.array([0.58, 0.35, 0.15], dtype=np.float32)
    b_alb[..., 3] = 1.0
    b_rgh = np.full((N, N), 0.44, dtype=np.float32)
    b_hgt = 0.50 + 0.06 * np.sin(yy * 0.14).astype(np.float32)

    # Horizontal casting rings
    ring_band = (yy % 8) < 3
    b_alb[ring_band, :3] *= 1.10
    for _ in range(140):
        vx = int(rng.integers(0, N))
        vy = int(rng.integers(0, N))
        vw = int(rng.integers(2, 8))
        vh = int(rng.integers(20, 90))
        is_verd = rng.random() > 0.52
        ys = np.arange(vy, vy + vh) % N
        xs = np.arange(vx, vx + vw) % N
        gy, gx = np.meshgrid(ys, xs, indexing="ij")
        if is_verd:
            b_alb[gy, gx, :3] = b_alb[gy, gx, :3] * 0.65 + np.array([0.22, 0.44, 0.39], dtype=np.float32) * 0.35
            b_rgh[gy, gx] = 0.68
        else:
            b_alb[gy, gx, :3] *= 0.70
            b_rgh[gy, gx] = 0.58
    for _ in range(90):
        cx, cy = int(rng.integers(0, N)), int(rng.integers(0, N))
        rad2 = rng.integers(12, 64)
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        b_hgt[d2 <= rad2] -= 0.18

    b_r_rgba = np.ones((N, N, 4), dtype=np.float32)
    b_r_rgba[..., :3] = np.clip(b_rgh, 0.18, 0.92)[..., None]
    bell_imgs = (
        _pack_rgba_image("Bell_Albedo", np.clip(b_alb, 0.0, 1.0), "sRGB"),
        _pack_rgba_image("Bell_Rough", b_r_rgba, "Non-Color"),
        _pack_rgba_image("Bell_Normal", _sobel_normal_rgba(np.clip(b_hgt, 0.0, 1.0), 2.8), "Non-Color"),
    )

    # --- Set 3: GantrySteel (512x512) ---
    g_alb = np.zeros((N, N, 4), dtype=np.float32)
    g_alb[..., :3] = np.array([0.33, 0.37, 0.44], dtype=np.float32)
    g_alb[..., 3] = 1.0
    g_rgh = np.full((N, N), 0.46, dtype=np.float32)
    g_hgt = np.full((N, N), 0.50, dtype=np.float32)
    for pos in (128, 256, 384):
        m = np.abs(yy - pos) <= 2
        g_alb[m, :3] *= 0.55
        g_hgt[m] = 0.20
    brush = rng.normal(0.0, 0.022, (N, N // 8)).repeat(8, axis=1).astype(np.float32)
    g_alb[..., :3] = np.clip(g_alb[..., :3] + brush[..., None], 0.05, 0.95)
    g_hgt = np.clip(g_hgt + brush * 1.2, 0.0, 1.0)
    g_r_rgba = np.ones((N, N, 4), dtype=np.float32)
    g_r_rgba[..., :3] = g_rgh[..., None]
    gantry_imgs = (
        _pack_rgba_image("Gantry_Albedo", g_alb, "sRGB"),
        _pack_rgba_image("Gantry_Rough", g_r_rgba, "Non-Color"),
        _pack_rgba_image("Gantry_Normal", _sobel_normal_rgba(g_hgt, 2.2), "Non-Color"),
    )

    # --- Set 4: TrackManganese (256x256) ---
    M = 256
    ty, tx = np.mgrid[0:M, 0:M]
    t_alb = np.zeros((M, M, 4), dtype=np.float32)
    t_alb[..., :3] = np.array([0.16, 0.18, 0.22], dtype=np.float32)
    t_alb[..., 3] = 1.0
    t_rgh = np.full((M, M), 0.62, dtype=np.float32)
    t_hgt = np.full((M, M), 0.35, dtype=np.float32)
    lug = ((ty % 32) >= 6) & ((ty % 32) <= 20) & (tx >= 10) & (tx <= M - 10)
    t_alb[lug, :3] = np.array([0.23, 0.25, 0.30], dtype=np.float32)
    t_hgt[lug] = 0.85
    t_rgh[lug] = 0.46
    t_r_rgba = np.ones((M, M, 4), dtype=np.float32)
    t_r_rgba[..., :3] = t_rgh[..., None]
    track_imgs = (
        _pack_rgba_image("Track_Albedo", t_alb, "sRGB"),
        _pack_rgba_image("Track_Rough", t_r_rgba, "Non-Color"),
        _pack_rgba_image("Track_Normal", _sobel_normal_rgba(t_hgt, 3.0), "Non-Color"),
    )

    return {
        "armor": armor_imgs,
        "bell": bell_imgs,
        "gantry": gantry_imgs,
        "track": track_imgs,
    }


# ---------------------------------------------------------------------------
# 3. Blender 4.0 Principled BSDF v2 Material Builders
# ---------------------------------------------------------------------------
def set_bsdf(bsdf, names, val):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = val
            return bsdf.inputs[n]
    return None


def make_textured_pbr_mat(name, imgs, metallic=0.78, coat=0.14, normal_strength=0.85, tint=(1.0, 1.0, 1.0, 1.0)):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    set_bsdf(bsdf, ["Coat Weight", "Clearcoat"], coat)
    set_bsdf(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.45)

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = imgs[0]
    tex_rgh = nt.nodes.new("ShaderNodeTexImage")
    tex_rgh.image = imgs[1]
    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = imgs[2]

    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = normal_strength

    if tint != (1.0, 1.0, 1.0, 1.0):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = tint
        nt.links.new(tex_alb.outputs["Color"], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    nt.links.new(tex_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_solid_mat(
    name,
    color,
    metallic=0.8,
    roughness=0.4,
    coat=0.0,
    emission=None,
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    set_bsdf(bsdf, ["Coat Weight", "Clearcoat"], coat)
    set_bsdf(bsdf, ["Coat Roughness", "Clearcoat Roughness"], 0.08)
    if emission is not None:
        set_bsdf(bsdf, ["Emission Color", "Emission"], (*emission[:3], 1.0))
        set_bsdf(bsdf, ["Emission Strength"], emission_strength)
    if alpha < 0.999:
        mat.blend_method = "BLEND"
        bsdf.inputs["Alpha"].default_value = alpha
    return mat


# ---------------------------------------------------------------------------
# 4. BMesh Geometry, Box-UV, Booleans, Bevels & Curves Helpers
# ---------------------------------------------------------------------------
def assign_box_uv(bm, scale=0.32):
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def finalize_bmesh_object(name, bm, col, mat=None, smooth=False, uv_scale=0.30, bevel_w=0.0, bevel_seg=2):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    assign_box_uv(bm, scale=uv_scale)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    if mat is not None:
        obj.data.materials.append(mat)
    if bevel_w > 0.0:
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_w
        bev.segments = bevel_seg
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(30.0)
        bev.harden_normals = False
    return obj


def apply_boolean_cut(target_obj, cutter_obj, operation="DIFFERENCE"):
    mod = target_obj.modifiers.new(name="BoolCut", type="BOOLEAN")
    mod.operation = operation
    mod.solver = "FAST"
    mod.object = cutter_obj
    bpy.context.view_layer.update()
    with bpy.context.temp_override(object=target_obj, active_object=target_obj):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter_obj, do_unlink=True)


def make_box_bm(sx, sy, sz, offset=(0.0, 0.0, 0.0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if offset != (0.0, 0.0, 0.0):
        bmesh.ops.translate(bm, vec=offset, verts=bm.verts)
    return bm


def make_side_extrude_bm(poly_yz, width_x, x_center=0.0):
    # poly_yz: list of (y_bl, z_bl) in Blender space (-Y=Front, +Y=Rear, +Z=Up)
    bm = bmesh.new()
    verts_l = [bm.verts.new((x_center - width_x * 0.5, p[0], p[1])) for p in poly_yz]
    f0 = bm.faces.new(verts_l)
    res = bmesh.ops.extrude_face_region(bm, geom=[f0])
    ext_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(width_x, 0.0, 0.0), verts=ext_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_front_extrude_bm(poly_xz, depth_y, y_center=0.0):
    # poly_xz: list of (x_bl, z_bl)
    bm = bmesh.new()
    verts_f = [bm.verts.new((p[0], y_center - depth_y * 0.5, p[1])) for p in poly_xz]
    f0 = bm.faces.new(verts_f)
    res = bmesh.ops.extrude_face_region(bm, geom=[f0])
    ext_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0.0, depth_y, 0.0), verts=ext_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_lathe_z_bm(profile_rz, steps=32):
    # profile_rz: list of (r, z) revolved around Z axis
    bm = bmesh.new()
    verts = [bm.verts.new((r, 0.0, z)) for r, z in profile_rz]
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    bmesh.ops.spin(
        bm,
        geom=verts + edges,
        cent=(0.0, 0.0, 0.0),
        axis=(0.0, 0.0, 1.0),
        angle=math.pi * 2.0,
        steps=steps,
        use_merge=True,
    )
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_curve_obj(name, points, radius, col, mat, bevel_res=4, cyclic=False):
    cdata = bpy.data.curves.new(name=name + "_Curve", type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = 3 if bevel_res <= 2 else 8
    cdata.bevel_depth = radius
    cdata.bevel_resolution = bevel_res
    cdata.use_fill_caps = True
    spline = cdata.splines.new("NURBS" if len(points) >= 4 else "POLY")
    spline.points.add(len(points) - 1)
    for idx, pt in enumerate(points):
        spline.points[idx].co = (pt[0], pt[1], pt[2], 1.0)
    if spline.type == "NURBS":
        spline.use_endpoint_u = True
        spline.order_u = min(4, len(points))
    spline.use_cyclic_u = cyclic
    obj = bpy.data.objects.new(name, cdata)
    link_obj(obj, col)
    obj.data.materials.append(mat)
    return obj


def make_empty(name, loc=(0.0, 0.0, 0.0), col=None, parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_size = 0.4
    emp.empty_display_type = "PLAIN_AXES"
    emp.location = loc
    link_obj(emp, col)
    if parent is not None:
        emp.parent = parent
    return emp


# ---------------------------------------------------------------------------
# 5. Build Full Boss Hierarchy
# ---------------------------------------------------------------------------
def build_boss():
    clear_scene()
    imgs = generate_pbr_texture_sets()

    # Materials
    armor_mat = make_textured_pbr_mat("DarkIronArmorMat", imgs["armor"], metallic=0.78, coat=0.14, normal_strength=0.88)
    damaged_armor_mat = make_textured_pbr_mat(
        "DamagedArmorMat", imgs["armor"], metallic=0.72, coat=0.05, normal_strength=1.0, tint=(0.76, 0.42, 0.38, 1.0)
    )
    gantry_mat = make_textured_pbr_mat("GantrySteelMat", imgs["gantry"], metallic=0.76, coat=0.12, normal_strength=0.80)
    bell_mat = make_textured_pbr_mat("CastBellBronzeMat", imgs["bell"], metallic=0.82, coat=0.18, normal_strength=0.95)
    track_mat = make_textured_pbr_mat("TrackManganeseMat", imgs["track"], metallic=0.65, coat=0.05, normal_strength=1.0)

    dark_steel_mat = make_solid_mat("DarkSteelMat", (0.14, 0.16, 0.21), metallic=0.86, roughness=0.40)
    chrome_mat = make_solid_mat("ChromeMat", (0.58, 0.62, 0.69), metallic=0.92, roughness=0.26, coat=0.35)
    hazard_yellow_mat = make_solid_mat("HazardYellowMat", (0.95, 0.72, 0.08), metallic=0.40, roughness=0.36, coat=0.3)
    chain_mat = make_solid_mat(
        "ChainSteelMat", (0.52, 0.56, 0.62), metallic=0.88, roughness=0.34, emission=(1.0, 0.14, 0.10), emission_strength=0.0
    )
    visor_emissive_mat = make_solid_mat(
        "VisorCrimsonMat", (1.0, 0.22, 0.28), metallic=0.1, roughness=0.22, emission=(1.0, 0.16, 0.18), emission_strength=4.5
    )
    headlight_mat = make_solid_mat(
        "HeadlightGlowMat", (1.0, 0.94, 0.72), metallic=0.1, roughness=0.15, emission=(1.0, 0.88, 0.45), emission_strength=4.2
    )
    horn_driver_mat = make_solid_mat(
        "HornPiezoMat", (0.52, 0.36, 0.96), metallic=0.15, roughness=0.25, emission=(0.48, 0.28, 0.96), emission_strength=3.6
    )
    cryo_vat_mat = make_solid_mat(
        "CryoVatGlassMat", (0.18, 0.78, 0.86), metallic=0.08, roughness=0.12, coat=1.0, emission=(0.06, 0.55, 0.65), emission_strength=1.1, alpha=0.82
    )
    cryo_frost_mat = make_solid_mat(
        "CryoFrostMat", (0.76, 0.92, 0.95), metallic=0.20, roughness=0.34, coat=0.45, emission=(0.25, 0.72, 0.80), emission_strength=0.25
    )
    turbine_shell_mat = make_solid_mat("TurbineOrangeMat", (0.96, 0.42, 0.06), metallic=0.68, roughness=0.34, coat=0.45)
    turbine_glow_mat = make_solid_mat(
        "TurbineBurnerMat", (1.0, 0.92, 0.72), metallic=0.1, roughness=0.20, emission=(1.0, 0.52, 0.12), emission_strength=5.2
    )
    salt_thorn_mat = make_solid_mat(
        "SaltThornMat", (0.62, 0.84, 0.99), metallic=0.08, roughness=0.14, coat=1.0, emission=(0.20, 0.75, 0.88), emission_strength=0.65, alpha=0.86
    )
    slam_ring_mat = make_solid_mat(
        "SlamRingMat", (1.0, 0.22, 0.35), metallic=0.0, roughness=0.4, emission=(1.0, 0.18, 0.30), emission_strength=3.2, alpha=0.72
    )
    breach_crack_mat = make_solid_mat(
        "BreachCrackMat", (1.0, 0.48, 0.12), metallic=0.1, roughness=0.2, emission=(1.0, 0.32, 0.02), emission_strength=6.0
    )
    smoke_mat = make_solid_mat("SmokeSootMat", (0.12, 0.13, 0.16), metallic=0.0, roughness=0.95, alpha=0.76)
    ember_mat = make_solid_mat(
        "EmberSparkMat", (1.0, 0.75, 0.18), metallic=0.0, roughness=0.3, emission=(1.0, 0.55, 0.08), emission_strength=4.5
    )

    # Collections
    col_root = bpy.context.scene.collection
    col_left = make_collection("01_LeftCrawler")
    col_right = make_collection("02_RightCrawler")
    col_gantry = make_collection("03_GantryArchway")
    col_bell = make_collection("04_ChurchBellRig")
    col_pods = make_collection("05_DetachablePods")
    col_fx = make_collection("06_BattleFX")
    col_studio = make_collection("07_StudioRig")

    boss_root = make_empty("PendulumBossRoot", (0, 0, 0), col_root)
    TRACK_OFFSET_X = 4.80

    # --- Helper: Build Crawler Side (+1 Left, -1 Right) ---
    def build_crawler(side_sign):
        is_left = side_sign > 0
        prefix = "Left" if is_left else "Right"
        col = col_left if is_left else col_right
        c_root = make_empty(f"{prefix}CrawlerRoot", (side_sign * TRACK_OFFSET_X, 0.0, 0.0), col, boss_root)

        # 1. Track Loop & 36 Articulated Grouser Pads (-Y = Front, +Y = Rear, +Z = Up, minZ = 0.000)
        rear_c = (2.58, 0.80, 0.44)   # y_bl = +2.58 (Rear)
        front_c = (-2.60, 0.84, 0.42) # y_bl = -2.60 (Front)
        flat_z = 0.052

        loop_pts = []
        # Bottom flat run: Rear -> Front (counter-clockwise in Y-Z? Let's trace explicitly!)
        loop_pts.extend([(1.78, flat_z), (0.0, flat_z), (-1.78, flat_z)])
        loop_pts.append((-2.38, 0.28))
        # Front idler arc (pointing -Y)
        for k in range(8):
            a = -0.35 * math.pi + (k / 7.0) * (0.9 * math.pi)
            loop_pts.append((
                front_c[0] - math.cos(a) * (front_c[2] + 0.04),
                front_c[1] + math.sin(a) * (front_c[2] + 0.04),
            ))
        # Top return run
        loop_pts.extend([(-1.45, 1.32), (0.0, 1.33), (1.45, 1.32)])
        # Rear sprocket arc (pointing +Y)
        for k in range(8):
            a = 0.48 * math.pi + (k / 7.0) * (0.9 * math.pi)
            loop_pts.append((
                rear_c[0] - math.cos(a) * (rear_c[2] + 0.04),
                rear_c[1] + math.sin(a) * (rear_c[2] + 0.04),
            ))
        loop_pts.append((2.38, 0.26))

        # Continuous manganese belt band (outer loop minus inner loop in Y-Z plane)
        bm_belt = bmesh.new()
        cy_c, cz_c = 0.0, 0.68
        outer_v = [bm_belt.verts.new((-0.53, p[0], p[1])) for p in loop_pts]
        inner_v = []
        for p in loop_pts:
            dy = p[0] - cy_c
            dz = p[1] - cz_c
            ln = math.hypot(dy, dz) or 1.0
            inner_v.append(bm_belt.verts.new((-0.53, p[0] - (dy / ln) * 0.075, max(0.095, p[1] - (dz / ln) * 0.075))))
        n_l = len(loop_pts)
        ring_faces = []
        for i in range(n_l):
            j = (i + 1) % n_l
            ring_faces.append(bm_belt.faces.new((outer_v[i], outer_v[j], inner_v[j], inner_v[i])))
        res_b = bmesh.ops.extrude_face_region(bm_belt, geom=ring_faces)
        ext_bv = [g for g in res_b["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm_belt, vec=(1.06, 0.0, 0.0), verts=ext_bv)
        belt_obj = finalize_bmesh_object(f"{prefix}TrackBelt", bm_belt, col, track_mat, bevel_w=0.012, bevel_seg=1)
        belt_obj.parent = c_root

        # 36 Articulated Grouser Pads
        seg_lens = []
        total_len = 0.0
        for i in range(n_l):
            p0 = loop_pts[i]
            p1 = loop_pts[(i + 1) % n_l]
            d = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
            seg_lens.append(d)
            total_len += d

        bm_pads = bmesh.new()
        bm_broken_pads = bmesh.new() if is_left else None
        for k in range(36):
            target_s = (k / 36.0) * total_len
            acc = 0.0
            idx = 0
            while idx < n_l - 1 and acc + seg_lens[idx] < target_s:
                acc += seg_lens[idx]
                idx += 1
            p0 = loop_pts[idx]
            p1 = loop_pts[(idx + 1) % n_l]
            sl = max(seg_lens[idx], 1e-4)
            u = (target_s - acc) / sl
            py = p0[0] + (p1[0] - p0[0]) * u
            pz = p0[1] + (p1[1] - p0[1]) * u
            ty = (p1[0] - p0[0]) / sl
            tz = (p1[1] - p0[1]) / sl
            # Determine outward normal pointing away from track center (0, 0.68)
            ny, nz = tz, -ty
            if ny * (py - 0.0) + nz * (pz - 0.68) < 0:
                ny, nz = -ny, -nz

            pz_clamped = max(0.044, pz + nz * 0.008)
            py_pos = py + ny * 0.008
            # Angle around X so local -Z maps to (ny, nz): rotateX(theta) maps (0,0,-1)->(0, sin(theta), -cos(theta))
            rx = math.atan2(ny, -nz)
            target_bm = bm_broken_pads if (is_left and 15 <= k <= 20) else bm_pads

            # Base shoe + grouser cleat
            pad_verts = bmesh.ops.create_cube(target_bm, size=1.0)["verts"]
            bmesh.ops.scale(target_bm, vec=(1.18, 0.27, 0.052), verts=pad_verts)
            lug_verts = bmesh.ops.create_cube(target_bm, size=1.0)["verts"]
            bmesh.ops.scale(target_bm, vec=(1.15, 0.065, 0.036), verts=lug_verts)
            bmesh.ops.translate(target_bm, vec=(0.0, 0.0, -0.025), verts=lug_verts)

            both = pad_verts + lug_verts
            rot_m = Matrix.Rotation(rx, 4, "X")
            bmesh.ops.rotate(target_bm, cent=(0, 0, 0), matrix=rot_m.to_3x3(), verts=both)
            bmesh.ops.translate(target_bm, vec=(0.0, py_pos, pz_clamped), verts=both)

        pads_obj = finalize_bmesh_object(f"{prefix}TrackPads", bm_pads, col, track_mat, bevel_w=0.008, bevel_seg=1)
        pads_obj.parent = c_root
        if bm_broken_pads is not None:
            bp_obj = finalize_bmesh_object("LeftBrokenPads", bm_broken_pads, col, track_mat, bevel_w=0.008, bevel_seg=1)
            bp_obj.parent = c_root

        # 2. Road Wheels, Front Idler, Toothed Rear Sprocket, Return Rollers & Bogie Springs
        bm_wheels = bmesh.new()
        def add_wheel_to_bm(bm, y_pos, z_pos, r_out, width, hub_r=0.16):
            hw = width * 0.5
            prof = [
                (0.001, -hw), (hub_r, -hw), (hub_r * 1.1, -hw * 0.65),
                (r_out * 0.72, -hw * 0.55), (r_out * 0.85, -hw * 0.92), (r_out, -hw * 0.92),
                (r_out, hw * 0.92), (r_out * 0.85, hw * 0.92), (r_out * 0.72, hw * 0.55),
                (hub_r * 1.1, hw * 0.65), (hub_r * 1.25, hw * 1.15), (0.001, hw * 1.15),
            ]
            bm_tmp = make_lathe_z_bm(prof, steps=24)
            bmesh.ops.rotate(bm_tmp, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=bm_tmp.verts)
            bmesh.ops.translate(bm_tmp, vec=(0.0, y_pos, z_pos), verts=bm_tmp.verts)
            m_tmp = bpy.data.meshes.new("_tmp_w")
            bm_tmp.to_mesh(m_tmp)
            bm_tmp.free()
            bm.from_mesh(m_tmp)
            bpy.data.meshes.remove(m_tmp)

        for wy in (-1.72, -0.86, 0.0, 0.86, 1.72):
            add_wheel_to_bm(bm_wheels, wy, 0.46, 0.39, 0.94, 0.14)
            # Axle bar
            ax_v = bmesh.ops.create_cone(bm_wheels, cap_ends=True, cap_tris=False, segments=12, radius1=0.095, radius2=0.095, depth=1.36)["verts"]
            bmesh.ops.rotate(bm_wheels, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=ax_v)
            bmesh.ops.translate(bm_wheels, vec=(0.0, wy, 0.46), verts=ax_v)

            # Helical coil spring curve
            s_pts = []
            for s in range(25):
                ang = (s / 24.0) * math.pi * 2.0 * 4.0
                s_pts.append((
                    (0.58 if is_left else -0.58) + math.cos(ang) * 0.085,
                    wy + math.sin(ang) * 0.085,
                    0.52 + (s / 24.0) * 0.42,
                ))
            sp_obj = make_curve_obj(f"{prefix}CoilSpring_{wy:.2f}", s_pts, 0.025, col, chrome_mat, bevel_res=2)
            sp_obj.parent = c_root

        add_wheel_to_bm(bm_wheels, front_c[0], front_c[1], 0.41, 0.96, 0.18)
        add_wheel_to_bm(bm_wheels, rear_c[0], rear_c[1], 0.43, 0.98, 0.20)
        # 14 Sprocket drive teeth on Rear wheel (+Y)
        for t in range(14):
            a = (t / 14.0) * math.pi * 2.0
            tv = bmesh.ops.create_cube(bm_wheels, size=1.0)["verts"]
            bmesh.ops.scale(bm_wheels, vec=(0.98, 0.085, 0.085), verts=tv)
            bmesh.ops.rotate(bm_wheels, cent=(0, 0, 0), matrix=Matrix.Rotation(a, 3, "X"), verts=tv)
            bmesh.ops.translate(bm_wheels, vec=(0.0, rear_c[0] + math.cos(a) * 0.45, rear_c[1] + math.sin(a) * 0.45), verts=tv)
        # 3 Return rollers
        for ry in (-1.40, 0.0, 1.40):
            rv = bmesh.ops.create_cone(bm_wheels, cap_ends=True, cap_tris=False, segments=14, radius1=0.145, radius2=0.145, depth=0.96)["verts"]
            bmesh.ops.rotate(bm_wheels, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=rv)
            bmesh.ops.translate(bm_wheels, vec=(0.0, ry, 1.15), verts=rv)

        wheels_obj = finalize_bmesh_object(f"{prefix}SuspensionWheels", bm_wheels, col, dark_steel_mat, smooth=True)
        wheels_obj.parent = c_root

        # 3. Main Armored Casemate Hull + BOOLEAN Slotted Skirts, Visor Alcove & Rear Louver Bay + BEVEL
        hull_profile = [
            (3.12, 0.88), (-2.65, 0.88), (-3.18, 1.18),
            (-2.82, 1.88), (-1.70, 2.12), (2.15, 2.12), (3.18, 1.62),
        ]
        bm_hull = make_side_extrude_bm(hull_profile, 2.26, 0.0)
        # Side mud-skirts joined into casemate for clean boolean slots
        for sx in (-1.18, 1.18):
            sv = bmesh.ops.create_cube(bm_hull, size=1.0)["verts"]
            bmesh.ops.scale(bm_hull, vec=(0.24, 5.75, 0.72), verts=sv)
            bmesh.ops.translate(bm_hull, vec=(sx, 0.04, 1.06), verts=sv)
        # Top deck plinth + turret ring
        dv = bmesh.ops.create_cube(bm_hull, size=1.0)["verts"]
        bmesh.ops.scale(bm_hull, vec=(2.05, 3.65, 0.34), verts=dv)
        bmesh.ops.translate(bm_hull, vec=(0.0, 0.15, 2.20), verts=dv)
        collar_bm = make_lathe_z_bm([(0.01, 0), (0.95, 0), (0.90, 0.14), (0.78, 0.22), (0.01, 0.22)], steps=24)
        bmesh.ops.translate(collar_bm, vec=(-side_sign * 0.15, 0.0, 2.34), verts=collar_bm.verts)
        m_col = bpy.data.meshes.new("_tmp_col")
        collar_bm.to_mesh(m_col)
        collar_bm.free()
        bm_hull.from_mesh(m_col)
        bpy.data.meshes.remove(m_col)

        casemate_obj = finalize_bmesh_object(f"{prefix}CrawlerCasemate", bm_hull, col, armor_mat, bevel_w=0.0, uv_scale=0.28)
        casemate_obj.parent = c_root

        # Boolean Cutters: 1) Front driver visor alcove (-Y), 2) Rear radiator recess (+Y), 3) Side mud-chutes
        cut_bm = bmesh.new()
        # Visor alcove
        vv = bmesh.ops.create_cube(cut_bm, size=1.0)["verts"]
        bmesh.ops.scale(cut_bm, vec=(1.08, 0.42, 0.26), verts=vv)
        bmesh.ops.rotate(cut_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(20.0), 3, "X"), verts=vv)
        bmesh.ops.translate(cut_bm, vec=(0.0, -2.90, 1.72), verts=vv)
        # Rear radiator recess
        rv = bmesh.ops.create_cube(cut_bm, size=1.0)["verts"]
        bmesh.ops.scale(cut_bm, vec=(1.60, 0.35, 0.56), verts=rv)
        bmesh.ops.translate(cut_bm, vec=(0.0, 3.10, 1.48), verts=rv)
        # Side skirt mud chutes
        for my in (-1.45, 0.0, 1.45):
            mv = bmesh.ops.create_cube(cut_bm, size=1.0)["verts"]
            bmesh.ops.scale(cut_bm, vec=(2.75, 0.85, 0.32), verts=mv)
            bmesh.ops.translate(cut_bm, vec=(0.0, my, 0.84), verts=mv)
        cutter_obj = finalize_bmesh_object(f"_Cutter_{prefix}", cut_bm, col)
        cutter_obj.parent = c_root
        apply_boolean_cut(casemate_obj, cutter_obj, "DIFFERENCE")

        # Add live Bevel modifier after Boolean cut for crisp hard-surface edges
        bev_hull = casemate_obj.modifiers.new(name="HullBevel", type="BEVEL")
        bev_hull.width = 0.032
        bev_hull.segments = 2
        bev_hull.limit_method = "ANGLE"
        bev_hull.angle_limit = math.radians(32.0)

        # 4. Front Siege Dozer Ram (-Y = Front, y_bl < -3.0)
        plow_profile = [(0.0, 0.18), (-0.52, 0.14), (-0.82, 0.38), (-0.56, 1.06), (-0.12, 1.10), (0.18, 0.56)]
        bm_plow = make_side_extrude_bm(plow_profile, 2.38, 0.0)
        bmesh.ops.translate(bm_plow, vec=(0.0, -3.05, 0.0), verts=bm_plow.verts)
        # 4 Chrome icebreaker teeth at leading edge (-Y)
        for tx in (-0.84, -0.28, 0.28, 0.84):
            tb = make_side_extrude_bm([(0, 0), (-0.36, 0.08), (-0.04, 0.32)], 0.16, tx)
            bmesh.ops.translate(tb, vec=(0.0, -3.68, 0.14), verts=tb.verts)
            mt = bpy.data.meshes.new("_tmp_t")
            tb.to_mesh(mt)
            tb.free()
            bm_plow.from_mesh(mt)
            bpy.data.meshes.remove(mt)
        # Hydraulic ram cylinders
        for px in (-0.65, 0.65):
            cv = bmesh.ops.create_cone(bm_plow, cap_ends=True, cap_tris=False, segments=12, radius1=0.11, radius2=0.11, depth=0.72)["verts"]
            bmesh.ops.rotate(bm_plow, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=cv)
            bmesh.ops.translate(bm_plow, vec=(px, -2.96, 0.72), verts=cv)
        dozer_obj = finalize_bmesh_object(f"{prefix}SiegeDozerRam", bm_plow, col, gantry_mat, bevel_w=0.025, bevel_seg=2)
        dozer_obj.parent = c_root

        # 5. Rear Exhaust Stacks (+Y = Rear, y_bl > +2.8) + Perforated Heat Shields + Whip Antenna
        bm_exh = make_box_bm(1.75, 0.72, 0.66, (0.0, 2.92, 1.65))
        exh_box = finalize_bmesh_object(f"{prefix}RearExhaust", bm_exh, col, dark_steel_mat, bevel_w=0.03)
        exh_box.parent = c_root
        for sx in (-0.58, 0.58):
            ex_pts = [
                (sx, 2.95, 1.55),
                (sx, 3.28, 2.25),
                (sx + side_sign * 0.12, 3.46, 3.05),
                (sx + side_sign * 0.22, 3.72, 3.42),
            ]
            st_obj = make_curve_obj(f"{prefix}ExhaustPipe_{sx:.2f}", ex_pts, 0.11, col, dark_steel_mat)
            st_obj.parent = c_root
            # Perforated SOLIDIFY heat shield collar
            bm_sh = bmesh.new()
            bmesh.ops.create_cone(bm_sh, cap_ends=False, cap_tris=False, segments=14, radius1=0.145, radius2=0.145, depth=0.82)
            bmesh.ops.rotate(bm_sh, cent=(0, 0, 0), matrix=Matrix.Rotation(0.32, 3, "X"), verts=bm_sh.verts)
            bmesh.ops.translate(bm_sh, vec=(sx + side_sign * 0.05, 3.36, 2.55), verts=bm_sh.verts)
            sh_obj = finalize_bmesh_object(f"{prefix}ExhaustShield_{sx:.2f}", bm_sh, col, gantry_mat, smooth=True)
            sol = sh_obj.modifiers.new(name="Solidify", type="SOLIDIFY")
            sol.thickness = 0.025
            sh_obj.parent = c_root

        # Whip Antenna
        whip_pts = [
            (side_sign * 0.72, 2.25, 2.24),
            (side_sign * 0.78, 2.42, 3.25),
            (side_sign * 0.88, 2.72, 4.35),
            (side_sign * 1.02, 3.12, 5.15),
        ]
        whip_obj = make_curve_obj(f"{prefix}WhipAntenna", whip_pts, 0.025, col, chrome_mat)
        whip_obj.parent = c_root

        # 6. Visors & Caged Searchlights (-Y = Front)
        bm_v = make_box_bm(0.84, 0.12, 0.09)
        bmesh.ops.rotate(bm_v, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(20.0), 3, "X"), verts=bm_v.verts)
        bmesh.ops.translate(bm_v, vec=(0.0, -2.90, 1.72), verts=bm_v.verts)
        visor_obj = finalize_bmesh_object(f"{prefix}VisorGlow", bm_v, col, visor_emissive_mat)
        visor_obj.parent = c_root

        bm_hl_case = bmesh.new()
        bm_hl_lens = bmesh.new()
        lamp_prof = [(0.01, -0.18), (0.18, -0.18), (0.24, 0.0), (0.26, 0.16), (0.22, 0.16), (0.18, 0.05), (0.01, 0.05)]
        for lx in (-0.78, 0.78):
            lbm = make_lathe_z_bm(lamp_prof, steps=18)
            bmesh.ops.rotate(lbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=lbm.verts)
            bmesh.ops.translate(lbm, vec=(lx, -2.92, 1.56), verts=lbm.verts)
            ml = bpy.data.meshes.new("_tmp_l")
            lbm.to_mesh(ml)
            lbm.free()
            bm_hl_case.from_mesh(ml)
            bpy.data.meshes.remove(ml)

            lens_v = bmesh.ops.create_cone(bm_hl_lens, cap_ends=True, cap_tris=False, segments=16, radius1=0.195, radius2=0.195, depth=0.06)["verts"]
            bmesh.ops.rotate(bm_hl_lens, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=lens_v)
            bmesh.ops.translate(bm_hl_lens, vec=(lx, -3.04, 1.56), verts=lens_v)

        hl_case_obj = finalize_bmesh_object(f"{prefix}SearchlightHousings", bm_hl_case, col, dark_steel_mat, smooth=True)
        hl_lens_obj = finalize_bmesh_object(f"{prefix}SearchlightLenses", bm_hl_lens, col, headlight_mat, smooth=True)
        hl_case_obj.parent = c_root
        hl_lens_obj.parent = c_root

        # 7. Gantry Pillar with BOOLEAN Gothic Lancet Cutout + Gussets + Power Conduits
        pillar_x = -side_sign * 0.15
        p_pivot = make_empty(f"{prefix}GantryPillarPivot", (pillar_x, 0.0, 2.34), col, c_root)

        bm_pil = make_box_bm(1.36, 1.38, 3.65, (0.0, 0.0, 1.91))
        for fy in (-0.70, 0.70):
            fv = bmesh.ops.create_cube(bm_pil, size=1.0)["verts"]
            bmesh.ops.scale(bm_pil, vec=(1.48, 0.18, 3.45), verts=fv)
            bmesh.ops.translate(bm_pil, vec=(0.0, fy, 1.91), verts=fv)
        # Fore & Aft Gussets
        gf = make_side_extrude_bm([(0, 0), (-1.22, 0), (-0.18, 1.55), (0, 1.55)], 0.34, 0.0)
        bmesh.ops.translate(gf, vec=(0.0, -0.65, 0.0), verts=gf.verts)
        gr = make_side_extrude_bm([(0, 0), (1.22, 0), (0.18, 1.55), (0, 1.55)], 0.34, 0.0)
        bmesh.ops.translate(gr, vec=(0.0, 0.65, 0.0), verts=gr.verts)
        for gbm in (gf, gr):
            mg = bpy.data.meshes.new("_tmp_g")
            gbm.to_mesh(mg)
            gbm.free()
            bm_pil.from_mesh(mg)
            bpy.data.meshes.remove(mg)
        # Gothic knee brace
        kp = [(0, 0), (0, 1.45), (-1.65, 1.45), (-1.65, 1.15), (-0.45, 0.25)] if is_left else [(0, 0), (0, 1.45), (1.65, 1.45), (1.65, 1.15), (0.45, 0.25)]
        kbm = make_front_extrude_bm(kp, 0.72, 0.0)
        bmesh.ops.translate(kbm, vec=(-side_sign * 0.55, 0.0, 2.34), verts=kbm.verts)
        mk = bpy.data.meshes.new("_tmp_k")
        kbm.to_mesh(mk)
        kbm.free()
        bm_pil.from_mesh(mk)
        bpy.data.meshes.remove(mk)

        pillar_obj = finalize_bmesh_object(f"{prefix}GantryPillar", bm_pil, col, gantry_mat, bevel_w=0.0)
        pillar_obj.parent = p_pivot

        # Boolean lancet lightening slot through center web of pillar
        bm_lancet = make_box_bm(2.2, 0.48, 1.75, (0.0, 0.0, 2.25))
        lancet_cutter = finalize_bmesh_object(f"_LancetCut_{prefix}", bm_lancet, col)
        lancet_cutter.parent = p_pivot
        apply_boolean_cut(pillar_obj, lancet_cutter, "DIFFERENCE")

        bev_pil = pillar_obj.modifiers.new(name="PillarBevel", type="BEVEL")
        bev_pil.width = 0.028
        bev_pil.segments = 2
        bev_pil.limit_method = "ANGLE"

        # Power Conduits climbing pillar
        for idx, cy_off in enumerate((-0.42, 0.42)):
            c_pts = [
                (side_sign * 0.52, cy_off, -0.05),
                (side_sign * 0.85, cy_off * 1.2, 0.85),
                (side_sign * 0.78, cy_off * 0.9, 2.25),
                (side_sign * 0.50, cy_off * 0.6, 3.55),
            ]
            c_obj = make_curve_obj(
                f"{prefix}Conduit_{idx}",
                c_pts,
                0.060 if idx == 0 else 0.046,
                col,
                dark_steel_mat if idx == 0 else hazard_yellow_mat,
            )
            c_obj.parent = p_pivot

        return c_root

    left_crawler_root = build_crawler(1)
    right_crawler_root = build_crawler(-1)

    # --- Overhead Gantry Archway + Winch Hoist + 180Hz Suppression Horns ---
    gantry_root = make_empty("OverheadGantryRoot", (0.0, 0.0, 0.0), col_gantry, boss_root)

    bm_bridge = make_box_bm(12.2, 1.72, 1.08, (0.0, 0.0, 6.45))
    for z_cap, sx, sy, sz in ((7.05, 12.5, 1.92, 0.22), (5.88, 11.4, 1.88, 0.20)):
        cv = bmesh.ops.create_cube(bm_bridge, size=1.0)["verts"]
        bmesh.ops.scale(bm_bridge, vec=(sx, sy, sz), verts=cv)
        bmesh.ops.translate(bm_bridge, vec=(0.0, 0.0, z_cap), verts=cv)
    bridge_obj = finalize_bmesh_object("OverheadCrossbeam", bm_bridge, col_gantry, gantry_mat, bevel_w=0.04, bevel_seg=2)
    bridge_obj.parent = gantry_root

    # Hazard yellow fascia plates & rivets
    bm_haz = bmesh.new()
    for hy in (-0.92, 0.92):
        for hx in (-3.2, 3.2):
            hv = bmesh.ops.create_cube(bm_haz, size=1.0)["verts"]
            bmesh.ops.scale(bm_haz, vec=(1.45, 0.08, 0.36), verts=hv)
            bmesh.ops.translate(bm_haz, vec=(hx, hy, 6.45), verts=hv)
    haz_obj = finalize_bmesh_object("CrossbeamHazardPlates", bm_haz, col_gantry, hazard_yellow_mat, bevel_w=0.015)
    haz_obj.parent = gantry_root

    # Winch Hoist Drums & Trunnion Bar
    bm_hoist = bmesh.new()
    drum_prof = [
        (0.001, -0.45), (0.46, -0.45), (0.46, -0.34), (0.32, -0.32),
        (0.32, 0.32), (0.46, 0.34), (0.46, 0.45), (0.001, 0.45),
    ]
    for dx in (-1.28, 1.28):
        dbm = make_lathe_z_bm(drum_prof, steps=24)
        bmesh.ops.rotate(dbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=dbm.verts)
        bmesh.ops.translate(dbm, vec=(dx, 0.0, 5.42), verts=dbm.verts)
        md = bpy.data.meshes.new("_tmp_d")
        dbm.to_mesh(md)
        dbm.free()
        bm_hoist.from_mesh(md)
        bpy.data.meshes.remove(md)
    trun_v = bmesh.ops.create_cone(bm_hoist, cap_ends=True, cap_tris=False, segments=16, radius1=0.14, radius2=0.14, depth=3.9)["verts"]
    bmesh.ops.rotate(bm_hoist, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=trun_v)
    bmesh.ops.translate(bm_hoist, vec=(0.0, 0.0, 5.42), verts=trun_v)
    hoist_obj = finalize_bmesh_object("WinchHoistAssembly", bm_hoist, col_gantry, dark_steel_mat, smooth=True)
    hoist_obj.parent = gantry_root

    # 4 Flared 180Hz Acoustic Suppression Horns facing -Y (Front) + Central Tuning Spire
    bm_horns = bmesh.new()
    bm_hdrivers = bmesh.new()
    horn_prof = [
        (0.001, 0.0), (0.16, 0.0), (0.14, 0.45), (0.24, 0.85), (0.46, 1.15),
        (0.42, 1.18), (0.20, 0.85), (0.08, 0.45), (0.001, 0.45),
    ]
    for hx in (-2.6, -1.35, 1.35, 2.6):
        hbm = make_lathe_z_bm(horn_prof, steps=28)
        # Rotate +Z lathe axis to point toward -Y (Front): rotateX(+90 deg) maps +Z -> -Y!
        bmesh.ops.rotate(hbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=hbm.verts)
        bmesh.ops.rotate(hbm, cent=(0, 0, 0), matrix=Matrix.Rotation(hx * 0.06, 3, "Z"), verts=hbm.verts)
        bmesh.ops.translate(hbm, vec=(hx, 0.35, 7.36), verts=hbm.verts)
        mh = bpy.data.meshes.new("_tmp_h")
        hbm.to_mesh(mh)
        hbm.free()
        bm_horns.from_mesh(mh)
        bpy.data.meshes.remove(mh)

        dv_p = bmesh.ops.create_cone(bm_hdrivers, cap_ends=True, cap_tris=False, segments=16, radius1=0.13, radius2=0.13, depth=0.08)["verts"]
        bmesh.ops.rotate(bm_hdrivers, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=dv_p)
        bmesh.ops.translate(bm_hdrivers, vec=(0.0, -0.48, 0.0), verts=dv_p)
        bmesh.ops.rotate(bm_hdrivers, cent=(0, 0, 0), matrix=Matrix.Rotation(hx * 0.06, 3, "Z"), verts=dv_p)
        bmesh.ops.translate(bm_hdrivers, vec=(hx, 0.35, 7.36), verts=dv_p)

    # Central Tuning Spire base & fork prongs
    sp_base = bmesh.ops.create_cone(bm_horns, cap_ends=True, cap_tris=False, segments=8, radius1=0.68, radius2=0.45, depth=0.55)["verts"]
    bmesh.ops.translate(bm_horns, vec=(0.0, 0.0, 7.35), verts=sp_base)
    for fx in (-0.24, 0.24):
        fv = bmesh.ops.create_cube(bm_horns, size=1.0)["verts"]
        bmesh.ops.scale(bm_horns, vec=(0.14, 0.18, 1.15), verts=fv)
        bmesh.ops.translate(bm_horns, vec=(fx, 0.0, 8.05), verts=fv)

    horns_obj = finalize_bmesh_object("AcousticHornsAssembly", bm_horns, col_gantry, gantry_mat, smooth=True)
    hdrivers_obj = finalize_bmesh_object("HornPiezoDrivers", bm_hdrivers, col_gantry, horn_driver_mat, smooth=True)
    horns_obj.parent = gantry_root
    hdrivers_obj.parent = gantry_root

    bm_orb = bmesh.new()
    bmesh.ops.create_icosphere(bm_orb, subdivisions=1, radius=0.22)
    bmesh.ops.translate(bm_orb, vec=(0.0, 0.0, 8.22), verts=bm_orb.verts)
    orb_obj = finalize_bmesh_object("SpireTuningOrb", bm_orb, col_gantry, visor_emissive_mat)
    orb_obj.parent = gantry_root

    # --- 100-Ton Church Bell Rig & Forged Clapper ---
    bell_rig = make_empty("ChurchBellRig", (0.0, 0.0, 5.42), col_bell, boss_root)
    bell_body_pivot = make_empty("ChurchBellBodyPivot", (0.0, 0.0, -2.05), col_bell, bell_rig)

    bell_prof = [
        (0.001, 0.18), (0.68, 0.16), (0.84, -0.10), (0.88, -0.55),
        (0.95, -0.95), (1.06, -1.42), (1.24, -1.88), (1.48, -2.26),
        (1.52, -2.42), (1.42, -2.48), (1.28, -2.35), (1.12, -1.96),
        (0.88, -1.42), (0.75, -0.80), (0.64, -0.15), (0.001, -0.05),
    ]
    bm_bell = make_lathe_z_bm(bell_prof, steps=64)
    bell_obj = finalize_bmesh_object("ChurchBellBody", bm_bell, col_bell, bell_mat, smooth=True, uv_scale=0.35)
    bell_obj.parent = bell_body_pivot

    # Cast-iron headstock yoke & canon loops & waist sound-bow ribs
    bm_yoke = make_box_bm(2.85, 0.72, 0.38, (0.0, 0.0, 0.34))
    for rx, r_rad, t_rad, rz in ((0, 0.87, 0.045, -0.25), (0, 1.05, 0.040, -1.35), (0, 1.37, 0.055, -2.08)):
        # Create torus ring via bmesh spin
        ring_p = [(r_rad + math.cos(a) * t_rad, rz + math.sin(a) * t_rad) for a in [i * math.pi * 2 / 12 for i in range(13)]]
        rbm = make_lathe_z_bm(ring_p, steps=48)
        mr = bpy.data.meshes.new("_tmp_r")
        rbm.to_mesh(mr)
        rbm.free()
        bm_yoke.from_mesh(mr)
        bpy.data.meshes.remove(mr)
    for cx in (-1.25, 1.25):
        l_p = [(0.19 + math.cos(a) * 0.065, math.sin(a) * 0.065) for a in [i * math.pi * 2 / 12 for i in range(13)]]
        lbm = make_lathe_z_bm(l_p, steps=20)
        bmesh.ops.rotate(lbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=lbm.verts)
        bmesh.ops.translate(lbm, vec=(cx, 0.0, 0.56), verts=lbm.verts)
        ml = bpy.data.meshes.new("_tmp_lg")
        lbm.to_mesh(ml)
        lbm.free()
        bm_yoke.from_mesh(ml)
        bpy.data.meshes.remove(ml)
    yoke_obj = finalize_bmesh_object("ChurchBellYoke", bm_yoke, col_bell, dark_steel_mat, bevel_w=0.02)
    yoke_obj.parent = bell_body_pivot

    # Embossed Cross Emblems on front (-Y) and rear (+Y) waist
    cross_poly = [
        (-0.14, -0.45), (0.14, -0.45), (0.14, 0.05), (0.36, 0.05),
        (0.36, 0.25), (0.14, 0.25), (0.14, 0.48), (-0.14, 0.48),
        (-0.14, 0.25), (-0.36, 0.25), (-0.36, 0.05), (-0.14, 0.05),
    ]
    bm_cross = bmesh.new()
    for y_sign in (-1, 1):
        cbm = make_front_extrude_bm(cross_poly, 0.09, 0.0)
        bmesh.ops.rotate(cbm, cent=(0, 0, 0), matrix=Matrix.Rotation(y_sign * 0.22, 3, "X"), verts=cbm.verts)
        bmesh.ops.translate(cbm, vec=(0.0, y_sign * 0.99, -1.05), verts=cbm.verts)
        mc = bpy.data.meshes.new("_tmp_c")
        cbm.to_mesh(mc)
        cbm.free()
        bm_cross.from_mesh(mc)
        bpy.data.meshes.remove(mc)
    cross_obj = finalize_bmesh_object("BellCrossEmblems", bm_cross, col_bell, hazard_yellow_mat, bevel_w=0.015)
    cross_obj.parent = bell_body_pivot

    # Internal Forged Bell Clapper
    clapper_prof = [(0.001, 0), (0.09, 0), (0.075, -1.65), (0.28, -1.92), (0.32, -2.14), (0.18, -2.36), (0.001, -2.42)]
    bm_clap = make_lathe_z_bm(clapper_prof, steps=24)
    clap_obj = finalize_bmesh_object("BellClapper", bm_clap, col_bell, chrome_mat, smooth=True)
    clap_obj.location = (0.0, 0.0, -0.15)
    clap_obj.parent = bell_body_pivot

    # --- 28 Twin Suspension Chain Links (14 per side) ---
    chains_root = make_empty("ChainsRoot", (0.0, 0.0, 0.0), col_bell, boss_root)
    link_prof = [(0.135 + math.cos(a) * 0.044, math.sin(a) * 0.044) for a in [i * math.pi * 2 / 12 for i in range(13)]]
    bm_link_base = make_lathe_z_bm(link_prof, steps=20)
    bmesh.ops.rotate(bm_link_base, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=bm_link_base.verts)
    bmesh.ops.recalc_face_normals(bm_link_base, faces=bm_link_base.faces)
    link_mesh = bpy.data.meshes.new("ChainLink_SharedMesh")
    bm_link_base.to_mesh(link_mesh)
    bm_link_base.free()
    for p in link_mesh.polygons:
        p.use_smooth = True
    link_mesh.materials.append(chain_mat)

    chain_links = {"L": [], "R": []}
    for side_key, sx in (("L", 1.25), ("R", -1.25)):
        top_z, bot_z = 5.38, 3.93
        for i in range(14):
            u = (i + 0.5) / 14.0
            lobj = bpy.data.objects.new(f"ChainLink_{side_key}_{i}", link_mesh)
            lobj.location = (sx, 0.0, top_z + (bot_z - top_z) * u)
            lobj.rotation_euler = (0.0, 0.0, (i % 2) * (math.pi * 0.5))
            link_obj(lobj, col_bell)
            lobj.parent = chains_root
            chain_links[side_key].append(lobj)

    # --- Detachable Cryo Pod (+X Left) & Turbine Pod (-X Right) ---
    # 1. Cryo Pod at (+6.42, +0.35, 1.98)
    cryo_pod = make_empty("DetachableCryoPod", (TRACK_OFFSET_X + 1.62, 0.35, 1.98), col_pods, boss_root)
    bm_cbr = make_box_bm(0.95, 2.25, 0.34, (-0.32, 0.0, -0.18))
    cbr_obj = finalize_bmesh_object("CryoClampBracket", bm_cbr, col_pods, hazard_yellow_mat, bevel_w=0.02)
    cbr_obj.parent = cryo_pod

    bm_ccr = make_box_bm(1.12, 2.48, 0.42, (0.12, 0.0, 0.02))
    for vy in (-0.58, 0.58):
        cv = bmesh.ops.create_cone(bm_ccr, cap_ends=True, cap_tris=False, segments=20, radius1=0.51, radius2=0.49, depth=0.16)["verts"]
        bmesh.ops.translate(bm_ccr, vec=(0.18, vy, 0.28), verts=cv)
    ccr_obj = finalize_bmesh_object("CryoCradle", bm_ccr, col_pods, dark_steel_mat, bevel_w=0.02)
    ccr_obj.parent = cryo_pod

    vat_prof = [(0.001, 0), (0.42, 0), (0.45, 0.14), (0.45, 1.02), (0.38, 1.20), (0.20, 1.32), (0.001, 1.35)]
    bm_vats = bmesh.new()
    bm_frost = make_box_bm(0.56, 1.48, 0.18, (0.18, 0.0, 1.62))
    for vy in (-0.58, 0.58):
        vbm = make_lathe_z_bm(vat_prof, steps=28)
        bmesh.ops.translate(vbm, vec=(0.18, vy, 0.22), verts=vbm.verts)
        mv = bpy.data.meshes.new("_tmp_v")
        vbm.to_mesh(mv)
        vbm.free()
        bm_vats.from_mesh(mv)
        bpy.data.meshes.remove(mv)

        fv = bmesh.ops.create_cone(bm_frost, cap_ends=True, cap_tris=False, segments=18, radius1=0.42, radius2=0.36, depth=0.18)["verts"]
        bmesh.ops.translate(bm_frost, vec=(0.18, vy, 1.48), verts=fv)

    vats_obj = finalize_bmesh_object("CryoDewarVats", bm_vats, col_pods, cryo_vat_mat, smooth=True)
    frost_obj = finalize_bmesh_object("CryoFrostManifold", bm_frost, col_pods, cryo_frost_mat, bevel_w=0.02)
    vats_obj.parent = cryo_pod
    frost_obj.parent = cryo_pod
    cpipe_obj = make_curve_obj("CryoCoolantPipe", [(0.18, 0, 1.56), (-0.22, 0, 1.25), (-0.48, 0, 0.25)], 0.065, col_pods, chrome_mat)
    cpipe_obj.parent = cryo_pod

    # 2. Turbine Pod at (-6.42, +0.35, 1.98)
    turbine_pod = make_empty("DetachableTurbinePod", (-TRACK_OFFSET_X - 1.62, 0.35, 1.98), col_pods, boss_root)
    bm_tbr = make_box_bm(0.95, 2.25, 0.34, (0.32, 0.0, -0.18))
    tbr_obj = finalize_bmesh_object("TurbineClampBracket", bm_tbr, col_pods, hazard_yellow_mat, bevel_w=0.02)
    tbr_obj.parent = turbine_pod

    bm_tcr = make_box_bm(1.12, 2.48, 0.42, (-0.12, 0.0, 0.02))
    tcr_obj = finalize_bmesh_object("TurbineCradle", bm_tcr, col_pods, dark_steel_mat, bevel_w=0.02)
    tcr_obj.parent = turbine_pod

    nac_prof = [(0.30, -1.25), (0.38, -0.95), (0.46, -0.45), (0.48, 0.55), (0.42, 1.05), (0.33, 1.18), (0.28, 1.12), (0.24, 0.65)]
    bm_nacs = bmesh.new()
    bm_burners = bmesh.new()
    for idx, tx_off in enumerate((-0.38, 0.44)):
        tz = 0.62 if idx == 0 else 0.72
        nx = -0.18 + tx_off * 0.45
        nbm = make_lathe_z_bm(nac_prof, steps=28)
        # Orient +Z (intake end 1.18) to -Y (Front) -> rotateX(+90 deg)
        bmesh.ops.rotate(nbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=nbm.verts)
        bmesh.ops.translate(nbm, vec=(nx, 0.0, tz), verts=nbm.verts)
        mn = bpy.data.meshes.new("_tmp_n")
        nbm.to_mesh(mn)
        nbm.free()
        bm_nacs.from_mesh(mn)
        bpy.data.meshes.remove(mn)

        # Afterburner core at rear (+Y = +1.24)
        bv = bmesh.ops.create_cone(bm_burners, cap_ends=True, cap_tris=False, segments=16, radius1=0.22, radius2=0.14, depth=0.36)["verts"]
        bmesh.ops.rotate(bm_burners, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi * 0.5, 3, "X"), verts=bv)
        bmesh.ops.translate(bm_burners, vec=(nx, 1.24, tz), verts=bv)

        # Rotatable 10-blade Compressor Fan at front intake (-Y = -0.92)
        bm_fan = bmesh.new()
        hv = bmesh.ops.create_cone(bm_fan, cap_ends=True, cap_tris=False, segments=12, radius1=0.11, radius2=0.01, depth=0.28)["verts"]
        bmesh.ops.rotate(bm_fan, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=hv)
        for b in range(10):
            ang = (b / 10.0) * math.pi * 2.0
            blv = bmesh.ops.create_cube(bm_fan, size=1.0)["verts"]
            bmesh.ops.scale(bm_fan, vec=(0.24, 0.02, 0.048), verts=blv)
            bmesh.ops.rotate(bm_fan, cent=(0, 0, 0), matrix=Matrix.Rotation(0.35, 3, "X"), verts=blv)
            bmesh.ops.translate(bm_fan, vec=(0.15, 0.04, 0.0), verts=blv)
            bmesh.ops.rotate(bm_fan, cent=(0, 0, 0), matrix=Matrix.Rotation(ang, 3, "Y"), verts=blv)
        fan_obj = finalize_bmesh_object(f"TurbineFan_{idx}", bm_fan, col_pods, chrome_mat)
        fan_obj.location = (nx, -0.92, tz)
        fan_obj.parent = turbine_pod

    nacs_obj = finalize_bmesh_object("TurbineNacelles", bm_nacs, col_pods, turbine_shell_mat, smooth=True)
    burners_obj = finalize_bmesh_object("TurbineBurners", bm_burners, col_pods, turbine_glow_mat, smooth=True)
    nacs_obj.parent = turbine_pod
    burners_obj.parent = turbine_pod

    # --- Battle FX Objects (Breach Cracks, Punish Salt Thorns, Shatter Smoke/Embers) ---
    # 1. LeftBreachCracks
    bm_cracks = bmesh.new()
    for sz, loc, rot in (
        ((0.14, 1.85, 0.16), (1.26, -0.35, 1.38), (-0.28, 0.12, -0.04)),
        ((1.45, 0.16, 0.14), (0.18, -1.85, 2.05), (0.0, 0.0, -0.36)),
        ((0.14, 0.18, 0.85), (-1.18, -0.85, 1.42), (-0.45, 0.0, 0.0)),
    ):
        cv = bmesh.ops.create_cube(bm_cracks, size=1.0)["verts"]
        bmesh.ops.scale(bm_cracks, vec=sz, verts=cv)
        bmesh.ops.rotate(bm_cracks, cent=(0, 0, 0), matrix=Euler(rot, "XYZ").to_matrix(), verts=cv)
        bmesh.ops.translate(bm_cracks, vec=loc, verts=cv)
    cracks_obj = finalize_bmesh_object("LeftBreachCracks", bm_cracks, col_fx, breach_crack_mat)
    cracks_obj.parent = left_crawler_root

    # 2. PunishSaltThornsFX
    punish_fx_root = make_empty("PunishSaltThornsFX", (0.0, 0.0, 0.0), col_fx, boss_root)
    bm_thorns = bmesh.new()
    salt_spots = [
        (-1.75, -2.85, 1.45, 0.34, -0.18, -0.24),
        (1.85, -2.55, 1.25, 0.30, 0.16, 0.26),
        (0.25, -3.45, 1.75, 0.38, -0.24, 0.12),
        (-0.95, -1.15, 0.95, 0.26, 0.22, -0.15),
        (1.15, -0.95, 1.10, 0.28, -0.15, 0.20),
    ]
    for sx, sy, sh, sr, rx, ry in salt_spots:
        tv = bmesh.ops.create_cone(bm_thorns, cap_ends=True, cap_tris=False, segments=6, radius1=sr, radius2=0.03, depth=sh)["verts"]
        bmesh.ops.rotate(bm_thorns, cent=(0, 0, 0), matrix=Euler((rx, ry, 0.4), "XYZ").to_matrix(), verts=tv)
        bmesh.ops.translate(bm_thorns, vec=(sx, sy, sh * 0.58), verts=tv)
    thorns_obj = finalize_bmesh_object("SaltThornCrystals", bm_thorns, col_fx, salt_thorn_mat, bevel_w=0.015)
    thorns_obj.parent = punish_fx_root

    ring_p = [(1.80 + math.cos(a) * 0.25, 0.02 + math.sin(a) * 0.015) for a in [i * math.pi * 2 / 8 for i in range(9)]]
    bm_sring = make_lathe_z_bm(ring_p, steps=48)
    sring_obj = finalize_bmesh_object("PunishSlamRing", bm_sring, col_fx, slam_ring_mat, smooth=True)
    sring_obj.location = (0.0, -1.85, 0.02)
    sring_obj.parent = punish_fx_root

    # 3. ShatterSmokeEmbersFX
    shatter_fx_root = make_empty("ShatterSmokeEmbersFX", (0.0, 0.0, 0.0), col_fx, boss_root)
    for i in range(8):
        bm_sm = bmesh.new()
        bmesh.ops.create_icosphere(bm_sm, subdivisions=1, radius=0.40)
        so = finalize_bmesh_object(f"SmokePuff_{i}", bm_sm, col_fx, smoke_mat, smooth=True)
        so.location = (TRACK_OFFSET_X + 0.15, 0.35, 2.2)
        so.parent = shatter_fx_root
    for i in range(12):
        bm_em = bmesh.new()
        bmesh.ops.create_icosphere(bm_em, subdivisions=0, radius=0.10)
        eo = finalize_bmesh_object(f"EmberSpark_{i}", bm_em, col_fx, ember_mat)
        eo.location = (TRACK_OFFSET_X + 0.15, 0.35, 2.2)
        eo.parent = shatter_fx_root

    return {
        "boss_root": boss_root,
        "left_crawler_root": left_crawler_root,
        "gantry_root": gantry_root,
        "bell_rig": bell_rig,
        "bell_body_pivot": bell_body_pivot,
        "clap_obj": clap_obj,
        "chain_links": chain_links,
        "chain_mat": chain_mat,
        "cracks_obj": cracks_obj,
        "punish_fx_root": punish_fx_root,
        "shatter_fx_root": shatter_fx_root,
        "col_studio": col_studio,
    }


# ---------------------------------------------------------------------------
# 6. Bounds Verification, .GLB Export, Cycles Studio Rig & Renders, .BLEND Save
# ---------------------------------------------------------------------------
def measure_boss_z_bounds(boss_root):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_z = float("inf")
    max_z = float("-inf")
    count = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        p = obj
        in_boss = False
        while p is not None:
            if p == boss_root:
                in_boss = True
                break
            p = p.parent
        if not in_boss:
            continue
        count += 1
        eval_obj = obj.evaluated_get(depsgraph)
        for v in eval_obj.bound_box:
            wz = (eval_obj.matrix_world @ Vector(v)).z
            min_z = min(min_z, wz)
            max_z = max(max_z, wz)
    return min_z, max_z, count


def select_hierarchy(root_obj):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.objects:
        p = obj
        while p is not None:
            if p == root_obj:
                obj.select_set(True)
                break
            p = p.parent


def setup_studio_and_cycles(rig):
    col_st = rig["col_studio"]
    scene = bpy.context.scene

    # World dark obsidian studio backdrop
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.015, 0.018, 0.032, 1.0)
    bg.inputs["Strength"].default_value = 0.8

    # Matte circular obsidian-salt studio disk at z = 0.000
    bm_fl = bmesh.new()
    bmesh.ops.create_cone(bm_fl, cap_ends=True, cap_tris=False, segments=72, radius1=42.0, radius2=42.0, depth=0.10)
    bmesh.ops.translate(bm_fl, vec=(0.0, 0.0, -0.05), verts=bm_fl.verts)
    floor_mat = make_solid_mat("StudioFloorMat", (0.045, 0.052, 0.075), metallic=0.22, roughness=0.78)
    finalize_bmesh_object("StudioFloor", bm_fl, col_st, floor_mat, smooth=True)

    # 3-Point Studio Area Lights
    def add_area(name, loc, target_loc, energy, size, color):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        direction = Vector(target_loc) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        link_obj(lobj, col_st)
        return lobj

    target = (0.0, 0.0, 3.1)
    add_area("KeyLight", (11.0, -12.0, 15.5), target, 4200.0, 7.0, (1.0, 0.95, 0.88))
    add_area("FillLight", (-13.0, -10.0, 8.5), target, 1800.0, 9.0, (0.65, 0.82, 1.0))
    add_area("RimViolet", (-4.0, 14.0, 11.5), target, 3600.0, 8.0, (0.78, 0.68, 1.0))
    add_area("RimWarm", (10.0, 11.0, 4.0), target, 1400.0, 6.0, (1.0, 0.56, 0.22))

    # Cameras
    def add_cam(name, loc, look_at):
        cdata = bpy.data.cameras.new(name=name)
        cdata.lens = 32.0
        cobj = bpy.data.objects.new(name, cdata)
        cobj.location = loc
        cobj.rotation_euler = (Vector(look_at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        link_obj(cobj, col_st)
        return cobj

    cam_45 = add_cam("Cam_45_Hero", (15.5, -17.5, 9.5), (0.0, 0.0, 3.85))
    cam_0 = add_cam("Cam_0_Front", (0.0, -21.5, 5.6), (0.0, 0.0, 3.85))

    # Cycles settings
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.045
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    try:
        if len(scene.cycles.bl_rna.properties["denoiser"].enum_items) > 0:
            scene.cycles.use_denoising = True
        else:
            scene.cycles.use_denoising = False
    except Exception:
        scene.cycles.use_denoising = False

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    try:
        scene.view_settings.look = "Medium High Contrast"
    except Exception:
        pass

    return cam_45, cam_0


def set_chain_links_between(links, top_pt, bot_pt):
    vec = Vector(bot_pt) - Vector(top_pt)
    length = max(vec.length, 0.001)
    dir_v = vec / length
    q_align = Vector((0, 0, 1)).rotation_difference(dir_v)
    for idx, lobj in enumerate(links):
        u = (idx + 0.5) / len(links)
        lobj.location = Vector(top_pt).lerp(Vector(bot_pt), u)
        q_twist = Euler((0, 0, (idx % 2) * (math.pi * 0.5)), "XYZ").to_quaternion()
        lobj.rotation_euler = (q_align @ q_twist).to_euler()


def pose_stalk(rig, swing_deg=18.0):
    rig["punish_fx_root"].hide_render = True
    for c in rig["punish_fx_root"].children:
        c.hide_render = True
    rig["shatter_fx_root"].hide_render = True
    for c in rig["shatter_fx_root"].children:
        c.hide_render = True
    rig["cracks_obj"].hide_render = True

    rig["bell_rig"].location = (0.0, 0.0, 5.42)
    rig["bell_rig"].rotation_euler = (0.0, math.radians(swing_deg), 0.0)
    rig["bell_body_pivot"].location = (0.0, 0.0, -2.05)
    rig["clap_obj"].rotation_euler = (0.0, math.radians(-swing_deg * 0.45), 0.0)

    bsdf = rig["chain_mat"].node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, ["Emission Strength"], 0.0)

    bpy.context.view_layer.update()
    mw = rig["bell_body_pivot"].matrix_world
    for side_key, sx in (("L", 1.25), ("R", -1.25)):
        yoke_w = mw @ Vector((sx, 0.0, 0.56))
        set_chain_links_between(rig["chain_links"][side_key], (sx, 0.0, 5.38), yoke_w)


def pose_punish(rig):
    rig["punish_fx_root"].hide_render = False
    for c in rig["punish_fx_root"].children:
        c.hide_render = False
    rig["shatter_fx_root"].hide_render = True
    for c in rig["shatter_fx_root"].children:
        c.hide_render = True
    rig["cracks_obj"].hide_render = True

    # Slammed forward onto -Y Front salt crust
    rig["bell_rig"].location = (0.0, -1.85, 2.77)
    rig["bell_rig"].rotation_euler = (-0.14, 0.07, 0.0)
    rig["bell_body_pivot"].location = (0.0, 0.0, 0.0)
    rig["clap_obj"].rotation_euler = (0.22, -0.15, 0.0)

    bsdf = rig["chain_mat"].node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, ["Emission Color", "Emission"], (1.0, 0.14, 0.08, 1.0))
    set_bsdf(bsdf, ["Emission Strength"], 9.5)

    bpy.context.view_layer.update()
    mw = rig["bell_body_pivot"].matrix_world
    for side_key, sx in (("L", 1.25), ("R", -1.25)):
        yoke_w = mw @ Vector((sx, 0.0, 0.56))
        set_chain_links_between(rig["chain_links"][side_key], (sx, 0.0, 5.38), yoke_w)


def main():
    t0 = time.time()
    rig = build_boss()

    # Check bounds in neutral rest pose before GLB export
    bpy.context.view_layer.update()
    min_z, max_z, mesh_cnt = measure_boss_z_bounds(rig["boss_root"])
    print(f"[BOUNDS] Meshes: {mesh_cnt}, minZ={min_z:.4f}, maxZ={max_z:.4f}")

    # Export clean GLB of PendulumBossRoot (rest pose, all objects visible)
    glb_path = os.path.join(OUT_DIR, "deafening_pendulum.glb")
    select_hierarchy(rig["boss_root"])
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    glb_size = os.path.getsize(glb_path)
    print(f"[EXPORT] GLB written: {glb_path} ({glb_size / 1024:.1f} KB)")

    # Setup Studio & Cycles
    cam_45, cam_0 = setup_studio_and_cycles(rig)
    scene = bpy.context.scene

    # Render 1: Cycles 45° Stalk Hero
    pose_stalk(rig, swing_deg=18.0)
    scene.camera = cam_45
    png_stalk = os.path.join(RENDER_DIR, "cycles_45_stalk.png")
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = png_stalk
    bpy.ops.render.render(write_still=True)

    # Save JPEG copy for lightweight inline viewer embed
    img1 = bpy.data.images.load(png_stalk)
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 86
    img1.save_render(os.path.join(TMP_JPG_DIR, "cycles_45_stalk.jpg"))
    bpy.data.images.remove(img1)
    print(f"[CYCLES] Rendered {png_stalk} in {time.time() - t0:.1f}s")

    # Render 2: Cycles 0° Punish Red-Hot Chains + Salt Thorns
    t1 = time.time()
    pose_punish(rig)
    scene.camera = cam_0
    png_punish = os.path.join(RENDER_DIR, "cycles_0_punish.png")
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = png_punish
    bpy.ops.render.render(write_still=True)

    img2 = bpy.data.images.load(png_punish)
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 86
    img2.save_render(os.path.join(TMP_JPG_DIR, "cycles_0_punish.jpg"))
    bpy.data.images.remove(img2)
    print(f"[CYCLES] Rendered {png_punish} in {time.time() - t1:.1f}s")

    # Reset cleanly to Stalk hero pose & save compressed .blend
    pose_stalk(rig, swing_deg=18.0)
    scene.camera = cam_45
    blend_path = os.path.join(OUT_DIR, "deafening_pendulum.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)
    print(f"[SAVE] .blend written: {blend_path} ({os.path.getsize(blend_path) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
