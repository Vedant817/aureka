"""Fallback/native deck renderer: deck.json -> PPTX + slide renders + PDF + text metrics.

Used when desktop PowerPoint COM automation is unavailable. Consumes the
same deck.json spec as build-native.ps1 (960x540 pt slides) and emits:
  build/AUreka-v2-delivery.pptx   (python-pptx, native shapes/text/video)
  build/AUreka-v2-delivery.pdf    (PIL renders, raster PDF)
  renders/SlideN.PNG              (1600x900 PIL renders for the viewer/inspector)
  build/text-metrics.json         (measured text bounds for inspect-deck.py)
Run after `node docs/presentation/build-deck.mjs`.
"""
import json
import pathlib

from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Pt

HERE = pathlib.Path(__file__).resolve().parent
BUILD = HERE / "build"
RENDERS = HERE / "renders"
SPEC = json.loads((HERE / "deck.json").read_text(encoding="utf-8-sig"))
OUT_STEM = "AUreka-v2-delivery"
SCALE = 1600 / 960
FONT_DIR = pathlib.Path("C:/Windows/Fonts")


def rgb(hexstr):
    return RGBColor.from_string(hexstr)


def pic_crop_fractions(frame_w, frame_h, img_w, img_h, focus_x):
    """Crop fractions (left, top, right, bottom) to fill frame, focus-weighted."""
    box_ratio = frame_w / frame_h
    img_ratio = img_w / img_h
    if img_ratio > box_ratio:  # too wide: crop sides
        visible = box_ratio / img_ratio
        total = 1.0 - visible
        left = total * focus_x
        return left, 0.0, total - left, 0.0
    visible = img_ratio / box_ratio
    total = 1.0 - visible
    top = total * 0.5
    return 0.0, top, 0.0, total - top


def shape_type(code):
    return {1: MSO_SHAPE.RECTANGLE, 5: MSO_SHAPE.ROUNDED_RECTANGLE, 9: MSO_SHAPE.OVAL}[code]


def set_slide_jump(shape, slide, target_slide):
    shape.click_action.target_slide = target_slide


def build_pptx():
    prs = Presentation()
    prs.slide_width = Pt(960)
    prs.slide_height = Pt(540)
    blank = prs.slide_layouts[6]
    # Pass 1: create every slide first so forward jump targets exist.
    precreated = []
    for spec_slide in SPEC["slides"]:
        slide = prs.slides.add_slide(blank)
        precreated.append(slide)
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = rgb(spec_slide["background"])
        if spec_slide.get("appendix"):
            slide._element.set("show", "0")
        # fade transition after cSld/complement element
        from pptx.oxml.ns import qn

        trans = slide._element.makeelement(qn("p:transition"), {"spd": "med", "dur": "700"})
        trans.append(trans.makeelement(qn("p:fade"), {}))
        insert_at = 1
        for idx, child in enumerate(slide._element):
            if child.tag.endswith("}clrMapOvr"):
                insert_at = idx + 1
        slide._element.insert(insert_at, trans)

    # Pass 2: populate items (jump targets now resolvable).
    for spec_slide, slide in zip(SPEC["slides"], precreated):
        for item in spec_slide["items"]:
            kind = item["type"]
            x, y, w, h = Pt(item["x"]), Pt(item["y"]), Pt(item.get("w", 0)), Pt(item.get("h", 0))
            if kind == "text":
                tb = slide.shapes.add_textbox(x, y, w, h)
                tf = tb.text_frame
                tf.word_wrap = True
                tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
                tf.vertical_anchor = MSO_ANCHOR.TOP
                lines = str(item["text"]).split("\n")
                for li, line in enumerate(lines):
                    para = tf.paragraphs[0] if li == 0 else tf.add_paragraph()
                    para.line_spacing = 1.02
                    align = item.get("align")
                    para.alignment = (
                        PP_ALIGN.CENTER if align == "center" else PP_ALIGN.RIGHT if align == "right" else PP_ALIGN.LEFT
                    )
                    run = para.add_run()
                    run.text = line
                    font = run.font
                    font.name = SPEC["font"]
                    font.size = Pt(item["size"])
                    font.bold = bool(item.get("bold"))
                    font.italic = bool(item.get("italic"))
                    font.underline = bool(item.get("underline"))
                    if item.get("color"):
                        font.color.rgb = rgb(item["color"])
                target = item.get("target")
                url = item.get("url")
                if url:
                    try:
                        tb.click_action.hyperlink.address = url
                    except Exception:
                        pass
                elif target:
                    set_slide_jump(tb, slide, prs.slides[target - 1])
            elif kind == "shape":
                shp = slide.shapes.add_shape(shape_type(item["shape"]), x, y, w, h)
                if item.get("fill"):
                    shp.fill.solid()
                    shp.fill.fore_color.rgb = rgb(item["fill"])
                else:
                    shp.fill.background()
                if item.get("line"):
                    shp.line.color.rgb = rgb(item["line"])
                    shp.line.width = Pt(item.get("weight") or 1)
                else:
                    shp.line.fill.background()
                shp.shadow.inherit = False
                if item.get("url"):
                    shp.click_action.hyperlink.address = item["url"]
                elif item.get("target"):
                    set_slide_jump(shp, slide, prs.slides[item["target"] - 1])
            elif kind == "line":
                conn = slide.shapes.add_connector(
                    MSO_CONNECTOR.STRAIGHT, x, y, Pt(item["x2"]), Pt(item["y2"])
                )
                if item.get("color"):
                    conn.line.color.rgb = rgb(item["color"])
                conn.line.width = Pt(item.get("weight") or 1)
                if item.get("arrow"):
                    from pptx.oxml.ns import qn

                    ln = conn.line._get_or_add_ln()
                    tail = ln.makeelement(qn("a:tailEnd"), {"type": "arrow", "w": "med", "len": "med"})
                    ln.append(tail)
                conn.shadow.inherit = False
            elif kind == "image":
                with Image.open(item["file"]) as im:
                    iw, ih = im.size
                pic = slide.shapes.add_picture(item["file"], x, y, w, h)
                cl, ct, cr, cb = pic_crop_fractions(item["w"], item["h"], iw, ih, item.get("focusX", 0.5))
                pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = cl, ct, cr, cb
            elif kind == "video":
                slide.shapes.add_movie(
                    item["file"], x, y, w, h,
                    poster_frame_image=item.get("poster"),
                    mime_type="video/mp4",
                )
        # notes in the same format as build-native.ps1
        notes = slide.notes_slide.notes_text_frame
        parts = ["Notes", *spec_slide.get("notes", []), "", ""] + ["Sources"] + list(spec_slide.get("sources", []))
        notes.text = "\r".join(parts)
    out = BUILD / f"{OUT_STEM}.pptx"
    prs.save(out)
    print(f"built {out} slides={len(prs.slides)}")


def font_for(size_pt, bold, italic):
    s = int(round(size_pt * SCALE))
    if bold:
        name = "arialbd.ttf"
    elif italic:
        name = "ariali.ttf"
    else:
        name = "arial.ttf"
    path = FONT_DIR / name
    if not path.exists():
        path = FONT_DIR / "arial.ttf"
    return ImageFont.truetype(str(path), s)


def wrap_lines(draw, text, font, max_w_px):
    lines = []
    for para in str(text).split("\n"):
        words = para.split()
        if not words:
            lines.append("")
            continue
        cur = words[0]
        for word in words[1:]:
            trial = cur + " " + word
            if draw.textlength(trial, font=font) <= max_w_px:
                cur = trial
            else:
                lines.append(cur)
                cur = word
        lines.append(cur)
    return lines


def crop_fill(im, w_px, h_px, focus_x):
    iw, ih = im.size
    box_ratio = w_px / h_px
    img_ratio = iw / ih
    if img_ratio > box_ratio:
        visible_w = int(ih * box_ratio)
        total = iw - visible_w
        left = int(total * focus_x)
        return im.crop((left, 0, left + visible_w, ih)).resize((w_px, h_px), Image.LANCZOS)
    visible_h = int(iw / box_ratio)
    top = int((ih - visible_h) * 0.5)
    return im.crop((0, top, iw, top + visible_h)).resize((w_px, h_px), Image.LANCZOS)


def build_renders_and_pdf():
    RENDERS.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    metrics = []
    pdf_pages = []
    for spec_slide in SPEC["slides"]:
        bg = tuple(int(spec_slide["background"][i : i + 2], 16) for i in (0, 2, 4))
        canvas = Image.new("RGB", (1600, 900), bg)
        draw = ImageDraw.Draw(canvas)
        for idx, item in enumerate(spec_slide["items"], 1):
            kind = item["type"]
            x, y = item["x"] * SCALE, item["y"] * SCALE
            if kind == "text":
                font = font_for(item["size"], item.get("bold"), item.get("italic"))
                w_px = item["w"] * SCALE
                lines = wrap_lines(draw, item["text"], font, w_px)
                line_h = item["size"] * 1.02
                bound_h = len(lines) * line_h
                bound_w = max((draw.textlength(l, font=font) / SCALE for l in lines), default=0)
                name = (item.get("role") or "Text") + f"_{idx}"
                metrics.append({
                    "slide": spec_slide["number"], "name": name, "text": item["text"],
                    "boxHeight": item["h"], "boundHeight": round(bound_h, 1),
                    "boxWidth": item["w"], "boundWidth": round(bound_w, 1),
                    "fontSize": item["size"],
                })
                color = tuple(int(item["color"][i : i + 2], 16) for i in (0, 2, 4)) if item.get("color") else (0, 0, 0)
                cy = y
                for line in lines:
                    lw = draw.textlength(line, font=font)
                    if item.get("align") == "center":
                        tx = x + (w_px - lw) / 2
                    elif item.get("align") == "right":
                        tx = x + w_px - lw
                    else:
                        tx = x
                    draw.text((tx, cy), line, font=font, fill=color)
                    cy += line_h * SCALE
            elif kind == "shape":
                fill = tuple(int(item["fill"][i : i + 2], 16) for i in (0, 2, 4)) if item.get("fill") else None
                outline = tuple(int(item["line"][i : i + 2], 16) for i in (0, 2, 4)) if item.get("line") else None
                width = max(1, int(round((item.get("weight") or 1) * SCALE)))
                box = [x, y, x + item["w"] * SCALE, y + item["h"] * SCALE]
                if item["shape"] == 9:
                    draw.ellipse(box, fill=fill, outline=outline, width=width if outline else 1)
                elif item["shape"] == 5:
                    draw.rounded_rectangle(box, radius=12 * SCALE, fill=fill, outline=outline, width=width if outline else 1)
                else:
                    draw.rectangle(box, fill=fill, outline=outline, width=width if outline else 1)
            elif kind == "line":
                color = tuple(int(item["color"][i : i + 2], 16) for i in (0, 2, 4)) if item.get("color") else (0, 0, 0)
                width = max(1, int(round((item.get("weight") or 1) * SCALE)))
                draw.line([x, y, item["x2"] * SCALE, item["y2"] * SCALE], fill=color, width=width)
            elif kind in ("image", "video"):
                src = item.get("poster") if kind == "video" else item["file"]
                with Image.open(src) as im:
                    fitted = crop_fill(im.convert("RGB"), int(item["w"] * SCALE), int(item["h"] * SCALE), item.get("focusX", 0.5))
                canvas.paste(fitted, (int(x), int(y)))
        out_png = RENDERS / f"Slide{spec_slide['number']}.PNG"
        canvas.save(out_png)
        pdf_pages.append(canvas.copy())
    (BUILD / "text-metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    pdf_pages[0].save(BUILD / f"{OUT_STEM}.pdf", save_all=True, append_images=pdf_pages[1:])
    print(f"renders+pdf done: {len(pdf_pages)} slides")


if __name__ == "__main__":
    BUILD.mkdir(parents=True, exist_ok=True)
    build_pptx()
    build_renders_and_pdf()
