import json
import sys
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import ListFlowable, ListItem, PageBreak, Paragraph, SimpleDocTemplate, Spacer


def bullet_list(items, style):
    if not items:
        return [Paragraph("None noted.", style)]

    return [
        ListFlowable(
            [ListItem(Paragraph(str(item), style)) for item in items],
            bulletType="bullet",
            start="circle",
            bulletFontName="Helvetica",
            bulletFontSize=9,
            leftIndent=16,
        )
    ]


def add_section(story, title, body_style, heading_style, items=None, text=None):
    story.append(Paragraph(title, heading_style))
    if text:
        story.append(Paragraph(text, body_style))
    if items is not None:
        story.extend(bullet_list(items, body_style))
    story.append(Spacer(1, 0.16 * inch))


def persona_block(persona, body_style, label_style, story):
    story.append(Paragraph(persona.get("name", "Participant"), label_style))
    story.append(Paragraph(persona.get("headline", ""), body_style))
    story.append(Paragraph(persona.get("demographicSnapshot", ""), body_style))
    story.append(Paragraph(persona.get("personality", ""), body_style))
    story.append(Spacer(1, 0.08 * inch))
    story.append(Paragraph("Motivations", label_style))
    story.extend(bullet_list(persona.get("motivations", []), body_style))
    story.append(Spacer(1, 0.08 * inch))
    story.append(Paragraph("Objections", label_style))
    story.extend(bullet_list(persona.get("objections", []), body_style))
    story.append(Spacer(1, 0.18 * inch))


def transcript_block(turn, body_style, label_style, story):
    heading = f'{turn.get("speakerName", "Participant")} | Round {int(turn.get("round", 0)) + 1} | {turn.get("sentiment", "mixed")}'
    story.append(Paragraph(heading, label_style))
    story.append(Paragraph(turn.get("message", ""), body_style))
    signals = turn.get("signals", [])
    if signals:
        story.append(Spacer(1, 0.05 * inch))
        story.append(Paragraph("Signals", label_style))
        story.extend(bullet_list(signals, body_style))
    story.append(Spacer(1, 0.16 * inch))


def build_pdf(session, output_path):
    output_path.parent.mkdir(parents=True, exist_ok=True)

    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=LETTER,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.7 * inch,
        bottomMargin=0.7 * inch,
        title=session.get("sessionTitle", "Focus Group Report"),
        author="Frontier Focus Group",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=21,
        leading=25,
        textColor=colors.HexColor("#7e2c1f"),
        spaceAfter=10,
        alignment=TA_LEFT,
    )
    section_style = ParagraphStyle(
        "SectionTitle",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
        textColor=colors.HexColor("#1e1c1a"),
        spaceBefore=2,
        spaceAfter=8,
    )
    label_style = ParagraphStyle(
        "Label",
        parent=styles["BodyText"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=colors.HexColor("#1e1c1a"),
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "Body",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#4b4338"),
        spaceAfter=6,
    )
    meta_style = ParagraphStyle(
        "Meta",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#655e57"),
        spaceAfter=4,
    )

    story = []
    story.append(Paragraph(session.get("sessionTitle", "Focus Group Report"), title_style))
    story.append(Paragraph(session.get("researchLens", ""), body_style))
    story.append(Spacer(1, 0.08 * inch))

    input_data = session.get("input", {})
    metadata_lines = [
        f'Demographic: {input_data.get("demographic", "")}',
        f'Product or concept: {input_data.get("product", "")}',
        f'Research objective: {input_data.get("goal", "")}',
        f'Tone: {input_data.get("tone", "")}',
        f'Agents: {input_data.get("agentCount", "")}',
        f'Rounds: {input_data.get("rounds", "")}',
        f'Model: {input_data.get("model", "")}',
    ]
    if input_data.get("castingNotes"):
        metadata_lines.append(f'Casting notes: {input_data.get("castingNotes")}')
    for line in metadata_lines:
        story.append(Paragraph(line, meta_style))

    story.append(Spacer(1, 0.18 * inch))

    insights = session.get("insights") or {}
    add_section(story, "Executive Summary", body_style, section_style, text=insights.get("summary", ""))
    add_section(story, "Top Themes", body_style, section_style, items=insights.get("topThemes", []))
    add_section(story, "Strongest Appeals", body_style, section_style, items=insights.get("strongestAppeals", []))
    add_section(story, "Largest Barriers", body_style, section_style, items=insights.get("largestBarriers", []))
    add_section(story, "Message Advice", body_style, section_style, items=insights.get("messageAdvice", []))
    add_section(story, "Product Moves", body_style, section_style, items=insights.get("productMoves", []))

    segment_notes = insights.get("segmentNotes", [])
    if segment_notes:
        story.append(Paragraph("Segment Notes", section_style))
        for note in segment_notes:
            story.append(
                Paragraph(
                    f'{note.get("personaName", "Participant")}: {note.get("takeaway", "")}',
                    body_style,
                )
            )
        story.append(Spacer(1, 0.16 * inch))

    story.append(PageBreak())
    story.append(Paragraph("Personas", section_style))
    for persona in session.get("personas", []):
        persona_block(persona, body_style, label_style, story)

    story.append(PageBreak())
    story.append(Paragraph("Source Material", section_style))
    materials = session.get("materialsUsed") or {}
    add_section(story, "Website URLs", body_style, section_style, items=materials.get("websiteUrls", []))
    add_section(story, "Image URLs", body_style, section_style, items=materials.get("imageUrls", []))
    add_section(story, "Local Uploads", body_style, section_style, items=materials.get("uploadedImages", []))
    retrieved = []
    for item in materials.get("retrievedSources", []):
        url = item.get("retrievedUrl") or item.get("url") or ""
        retrieved.append(f'{item.get("status", "unknown")}: {url}')
    add_section(story, "Retrieved Sources", body_style, section_style, items=retrieved)

    story.append(PageBreak())
    story.append(Paragraph("Transcript", section_style))
    for turn in session.get("transcript", []):
        transcript_block(turn, body_style, label_style, story)

    def draw_page_number(canvas, _doc):
        canvas.setFont("Helvetica", 9)
        canvas.setFillColor(colors.HexColor("#655e57"))
        canvas.drawRightString(7.5 * inch, 0.45 * inch, f"Page {_doc.page}")

    doc.build(story, onFirstPage=draw_page_number, onLaterPages=draw_page_number)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: generate_report.py <session-json> <output-pdf>")

    session_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    session = json.loads(session_path.read_text())
    build_pdf(session, output_path)


if __name__ == "__main__":
    main()
