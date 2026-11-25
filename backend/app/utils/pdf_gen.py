from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, ListFlowable, ListItem
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.lib import colors
import io
import json

def _esc(value) -> str:
    """Escape user text for ReportLab's mini-XML paragraphs."""
    text = str(value if value is not None else "")
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def generate_pdf_resume(resume) -> bytes:
    """Generate a PDF whose layout visibly matches the selected template."""
    buffer = io.BytesIO()
    template = (resume.template_id or "professional").lower()

    # Distinct visual identities — the same ones shown in the live preview.
    designs = {
        "professional": dict(color="#1e3a8a", accent="#dbeafe", align=TA_CENTER, size=24, band=False, border=True, section_size=12, label="center"),
        "modern":       dict(color="#00838f", accent="#ccfbf1", align=0,          size=26, band=True,  border=False, section_size=12, label="bar"),
        "creative":     dict(color="#7c3aed", accent="#ede9fe", align=0,          size=28, band=True,  border=False, section_size=13, label="bar"),
        "minimal":      dict(color="#111827", accent="#f3f4f6", align=0,          size=20, band=False, border=False, section_size=11, label="plain"),
        "executive":    dict(color="#b45309", accent="#fef3c7", align=0,          size=26, band=True,  border=False, section_size=12, label="bar"),
    }
    design = designs.get(template, designs["professional"])
    primary = design["color"]
    banded = design["band"]

    top_margin = 108 if banded else (36 if template == "minimal" else 54)
    doc = SimpleDocTemplate(
        buffer, pagesize=letter,
        leftMargin=54 if template != "minimal" else 40,
        rightMargin=54 if template != "minimal" else 40,
        topMargin=top_margin,
        bottomMargin=48,
    )

    def decorate(canvas, document):
        width, height = letter
        if banded:
            # Full-width coloured header band — distinctive per template.
            canvas.setFillColor(colors.HexColor(primary))
            canvas.rect(0, height - 92, width, 92, fill=1, stroke=0)
            canvas.setFillColor(colors.HexColor(design["accent"]))
            canvas.rect(0, height - 96, width, 4, fill=1, stroke=0)
        elif template == "professional":
            canvas.setStrokeColor(colors.HexColor(primary))
            canvas.setLineWidth(2)
            canvas.line(54, height - 42, width - 54, height - 42)

    doc.onFirstPage = decorate
    doc.onLaterPages = decorate

    styles = getSampleStyleSheet()
    title_color = "#ffffff" if banded else primary

    title_style = ParagraphStyle(
        "TitleStyle", parent=styles["Heading1"],
        fontSize=design["size"], textColor=colors.HexColor(title_color),
        alignment=design["align"], spaceAfter=6,
    )
    subtitle_style = ParagraphStyle(
        "SubtitleStyle", parent=styles["Normal"],
        fontSize=10, textColor=colors.HexColor(design["accent"] if banded else primary),
        alignment=design["align"], spaceAfter=10,
    )
    section_style = ParagraphStyle(
        "SectionStyle", parent=styles["Heading2"],
        fontSize=design["section_size"], textColor=colors.HexColor(primary),
        spaceBefore=12, spaceAfter=5,
        borderPadding=(0, 0, 3, 0) if design["border"] else (0, 0, 0, 0),
        borderWidth=1 if design["border"] else 0,
        borderColor=colors.HexColor(primary),
        borderStyle="solid" if design["border"] else None,
    )
    body_style = ParagraphStyle(
        "BodyStyle", parent=styles["Normal"],
        fontSize=10, textColor=colors.HexColor("#1f2937"), leading=14, spaceAfter=6,
    )

    story = []

    # Candidate name as the document header — never the file/template label.
    candidate = getattr(resume, "candidate_name", None)
    display_title = _esc(candidate or resume.title or "Professional Resume")
    display_title = (
        display_title.replace("_Resume", "").replace("AI_Synthesized_", "")
        .replace("LinkedIn Profile", "").strip() or "Professional Resume"
    )
    story.append(Paragraph(display_title, title_style))
    role = getattr(resume, "target_role", None) or ""
    if role:
        story.append(Paragraph(_esc(role), subtitle_style))
    story.append(Spacer(1, 8))
    
    # Summary
    if resume.summary:
        story.append(Paragraph("PROFESSIONAL SUMMARY", section_style))
        story.append(Paragraph(_esc(resume.summary), body_style))
        story.append(Spacer(1, 4))
    
    # Skills
    skills = json.loads(resume.parsed_skills or '[]')
    if skills:
        story.append(Paragraph("TECHNICAL SKILLS", section_style))
        story.append(Paragraph(_esc(", ".join(str(s) for s in skills)), body_style))
        story.append(Spacer(1, 4))
    
    # Experience
    experience = json.loads(resume.parsed_experience or '[]')
    if experience:
        story.append(Paragraph("WORK EXPERIENCE", section_style))
        for exp in experience:
            company = _esc(exp.get('company', 'Company'))
            position = _esc(exp.get('position', 'Position'))
            dates = _esc(f"{exp.get('start_date', '')} - {exp.get('end_date', 'Present')}")

            story.append(Paragraph(f"<b>{position}</b> &mdash; {company} ({dates})", body_style))
            if exp.get('description'):
                description = exp.get('description')
                # Support bullet arrays as well as plain strings.
                if isinstance(description, list):
                    for bullet in description:
                        story.append(Paragraph(f"&bull; {_esc(bullet)}", body_style))
                else:
                    story.append(Paragraph(_esc(description), body_style))
            story.append(Spacer(1, 4))
            
    # Projects
    projects = json.loads(resume.parsed_projects or '[]')
    if projects:
        story.append(Paragraph("PROJECTS", section_style))
        for proj in projects:
            title = _esc(proj.get('title') or proj.get('name') or 'Project')
            desc = proj.get('description', '')
            techs = proj.get('technologies') or ([proj['language']] if proj.get('language') else [])
            tech = _esc(", ".join(str(t) for t in techs)) if isinstance(techs, list) else _esc(techs)
            link = str(proj.get('link') or '')

            project_header = f"<b>{title}</b>"
            if tech:
                project_header += f" (<i>{tech}</i>)"
            if link.startswith(('http://', 'https://')):
                project_header += f" &mdash; <a href='{_esc(link)}'><u>Link</u></a>"

            story.append(Paragraph(project_header, body_style))
            if desc:
                if isinstance(desc, list):
                    for bullet in desc:
                        story.append(Paragraph(f"&bull; {_esc(bullet)}", body_style))
                else:
                    story.append(Paragraph(_esc(desc), body_style))
            story.append(Spacer(1, 4))

    # Education
    education = json.loads(resume.parsed_education or '[]')
    if education:
        story.append(Paragraph("EDUCATION", section_style))
        for edu in education:
            degree = _esc(edu.get('degree', 'Degree'))
            school = _esc(edu.get('school', 'School'))
            dates = _esc(f"{edu.get('start_date', '')} - {edu.get('end_date', '')}")
            story.append(Paragraph(f"<b>{degree}</b> from {school} ({dates})", body_style))
            story.append(Spacer(1, 4))

    # Certifications
    certifications = json.loads(resume.parsed_certifications or '[]')
    if certifications:
        story.append(Paragraph("CERTIFICATIONS", section_style))
        for cert in certifications:
            story.append(Paragraph(
                f"<b>{_esc(cert.get('name', 'Certification'))}</b> — {_esc(cert.get('issuer', ''))}",
                body_style,
            ))
        story.append(Spacer(1, 4))

    # Extra-curricular
    extracurricular = json.loads(getattr(resume, 'parsed_extracurricular', None) or '[]')
    if extracurricular:
        story.append(Paragraph("EXTRA-CURRICULAR", section_style))
        for item in extracurricular:
            story.append(Paragraph(
                f"<b>{_esc(item.get('name', 'Activity'))}</b> — {_esc(item.get('description', ''))}",
                body_style,
            ))
        story.append(Spacer(1, 4))

    # Links (social profiles from GitHub import etc.)
    try:
        links = json.loads(resume.raw_text or '[]')
        links = links.get('links', []) if isinstance(links, dict) else []
    except (ValueError, TypeError):
        links = []
    if links:
        story.append(Paragraph("LINKS", section_style))
        for link in links:
            if isinstance(link, dict) and link.get('url'):
                story.append(Paragraph(
                    f"<b>{_esc(link.get('label', 'Link'))}:</b> <a href='{_esc(link['url'])}'><u>{_esc(link['url'])}</u></a>",
                    body_style,
                ))

    # Build PDF
    doc.build(story)
    return buffer.getvalue()


def generate_pdf_cover_letter(full_name: str, body_text: str) -> bytes:
    """Generate PDF cover letter using reportlab."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, leftMargin=54, rightMargin=54, topMargin=54, bottomMargin=54)
    styles = getSampleStyleSheet()
    
    title_style = ParagraphStyle(
        'CoverLetterTitle',
        parent=styles['Heading1'],
        fontSize=22,
        textColor=colors.HexColor("#1e3a8a"),
        alignment=0, # Left aligned
        spaceAfter=20
    )
    
    body_style = ParagraphStyle(
        'CoverLetterBody',
        parent=styles['Normal'],
        fontSize=10.5,
        textColor=colors.HexColor("#334155"),
        leading=15,
        spaceAfter=12
    )
    
    story = []
    # Candidate Name
    story.append(Paragraph(f"<b>{full_name}</b>", title_style))
    story.append(Spacer(1, 10))
    
    # Body (split by newlines and add paragraphs)
    paragraphs = body_text.split('\n')
    for p in paragraphs:
        p_clean = p.strip()
        if p_clean:
            story.append(Paragraph(p_clean, body_style))
            
    doc.build(story)
    return buffer.getvalue()
