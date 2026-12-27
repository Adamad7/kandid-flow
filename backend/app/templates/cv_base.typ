// KandidFlow — ATS-Optimized Typst Resume Template (Single-Column)

// Read raw data from sys.inputs or fallback to empty JSON
#let raw_input = sys.inputs.at("cv_data", default: "{}")
#let cv_data = json(bytes(raw_input))
#let is_preview = sys.inputs.at("is_preview", default: "false") == "true"
#let section_only = sys.inputs.at("section_only", default: "false") == "true"
#let target-link(target_id, body) = if is_preview and not section_only { link("kf-target:" + target_id, body) } else { body }

// Candidate & Contact Details
#let full_name = cv_data.at("full_name", default: cv_data.at("name", default: "Jan Kowalski"))
#let job_title = cv_data.at("job_title", default: cv_data.at("target_role", default: cv_data.at("headline", default: none)))
#let contact = cv_data.at("contact_info", default: cv_data.at("contact", default: (:)))
#let lang = cv_data.at("language", default: "pl")

// Styling & Typography Configuration
#let styling_raw = cv_data.at("styling", default: (:))
#let styling = if type(styling_raw) == dictionary { styling_raw } else { (:) }

// Palette (Editorial Slate Hierarchy)
#let ink_primary = rgb("#0f172a")
#let ink_body = rgb("#1e293b")
#let ink_secondary = rgb("#475569")
#let ink_muted = rgb("#64748b")
#let ink_subtle = rgb("#94a3b8")
#let icon_hex = "#64748b"

// Inline vector icon helpers (self-contained SVGs, crisp at any zoom)
#let stroke-icon(svg_body, color_hex: icon_hex, size: 0.92em) = {
  let svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='" + color_hex + "' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" + svg_body + "</svg>"
  box(baseline: 16%, image(bytes(svg), format: "svg", height: size))
}

#let fill-icon(svg_body, color_hex: icon_hex, size: 0.92em) = {
  let svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='" + color_hex + "'>" + svg_body + "</svg>"
  box(baseline: 16%, image(bytes(svg), format: "svg", height: size))
}

#let icon_mail = stroke-icon("<rect width='20' height='16' x='2' y='4' rx='2'/><path d='m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'/>")
#let icon_phone = stroke-icon("<path d='M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'/>")
#let icon_location = stroke-icon("<path d='M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z'/><circle cx='12' cy='10' r='3'/>")
#let icon_linkedin = fill-icon("<path d='M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z'/>")
#let icon_github = fill-icon("<path d='M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z'/>")
#let icon_globe = stroke-icon("<circle cx='12' cy='12' r='10'/><path d='M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20'/><path d='M2 12h20'/>")
#let icon_ext(color_hex) = stroke-icon("<path d='M15 3h6v6'/><path d='M10 14 21 3'/><path d='M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'/>", color_hex: color_hex, size: 0.85em)
#let icon_github_colored(color_hex) = fill-icon("<path d='M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z'/>", color_hex: color_hex, size: 0.88em)

// Accent Color Configuration
#let accent_color_hex = styling.at("accent_color", default: "#2563eb")
#let accent_color_str = if accent_color_hex != none and accent_color_hex != "" {
  str(accent_color_hex)
} else {
  "#2563eb"
}
#let accent_color = rgb(accent_color_str)

// Link Display Mode: "url" (clean full URL) or "label" (short label like "GitHub", "LinkedIn")
#let link_display_mode_raw = styling.at("link_display_mode", default: "url")
#let link_display_mode = if link_display_mode_raw == "label" { "label" } else { "url" }

// Style helper routines
#let get-elem-style(styling_map, key) = {
  let val = styling_map.at(key, default: (:))
  if type(val) == dictionary { val } else { (:) }
}

#let resolve-font(elem_style, fallback_family) = {
  let fallback = if fallback_family != none and fallback_family != "" { fallback_family } else { "Inter" }
  let f = elem_style.at("font_family", default: fallback)
  let chosen = if f != none and f != "" { f } else { fallback }

  if chosen in ("Times New Roman", "Georgia", "Liberation Serif", "DejaVu Serif", "Noto Serif") {
    (chosen, "Liberation Serif", "DejaVu Serif", "Noto Serif")
  } else if chosen in ("Courier New", "Liberation Mono", "DejaVu Sans Mono", "Noto Mono") {
    (chosen, "Liberation Mono", "DejaVu Sans Mono", "Noto Mono")
  } else if chosen in ("Inter", "Roboto", "Open Sans", "Lato", "DejaVu Sans", "Noto Sans") {
    (chosen, fallback, "Inter", "Lato", "Liberation Sans", "DejaVu Sans", "Noto Sans")
  } else if chosen == "Arial" {
    ("Arial", "Liberation Sans", "Inter", "DejaVu Sans", "Noto Sans")
  } else {
    (chosen, fallback, "Inter", "Lato", "Liberation Sans", "DejaVu Sans", "Noto Sans")
  }
}

#let resolve-size(elem_style, default_pt) = {
  let s = elem_style.at("font_size_pt", default: default_pt)
  let num = if s != none { s } else { default_pt }
  float(num) * 1pt
}

#let resolve-weight(elem_style, default_weight) = {
  let w = elem_style.at("font_weight", default: default_weight)
  if w != none and w != "" { str(w) } else { default_weight }
}

// URL helpers for clean display labels and clickable PDF hyperlinks
#let clean-url-label(raw_url) = {
  let s = str(raw_url).trim()
  if s.starts-with("https://") {
    s = s.slice(8)
  } else if s.starts-with("http://") {
    s = s.slice(7)
  }
  if s.starts-with("www.") {
    s = s.slice(4)
  }
  if s.ends-with("/") and s.len() > 1 {
    s = s.slice(0, s.len() - 1)
  }
  s
}

#let ensure-href(raw_url) = {
  let s = str(raw_url).trim()
  if s == "" {
    ""
  } else if s.starts-with("https://") or s.starts-with("http://") or s.starts-with("mailto:") or s.starts-with("tel:") {
    s
  } else {
    "https://" + s
  }
}

#let smart-link(href, target_id, body) = {
  if is_preview and not section_only {
    link("kf-target:" + target_id, body)
  } else if not is_preview and not section_only and href != none and href != "" {
    link(href, body)
  } else {
    body
  }
}

#let pdf-link(href, body) = {
  if not is_preview and not section_only and href != none and href != "" {
    link(href, body)
  } else {
    body
  }
}

// Margins
#let margin_x_val = styling.at("margin_x_cm", default: 1.6)
#let margin_y_val = styling.at("margin_y_cm", default: 1.5)
#let margin_x = float(if margin_x_val != none { margin_x_val } else { 1.6 }) * 1cm
#let margin_y = float(if margin_y_val != none { margin_y_val } else { 1.5 }) * 1cm

#set page(
  paper: "a4",
  height: if section_only { auto } else { 29.7cm },
  margin: if section_only { (x: 0.45cm, y: 0.4cm) } else { (x: margin_x, y: margin_y) },
  footer-descent: 45%,
  footer: if section_only { none } else {
    context {
      let total = counter(page).final().first()
      if total > 1 {
        align(right)[
          #text(size: 7.5pt, fill: ink_subtle, number-width: "tabular")[
            #counter(page).display("1 / 1", both: true)
          ]
        ]
      }
    }
  },
)

// Global Document & Section Typography
#let doc_font = styling.at("document_font_family", default: "Inter")
#let doc_font_fallback = if doc_font != none and doc_font != "" { doc_font } else { "Inter" }

#let sec_text_style = get-elem-style(styling, "section_text")
#let sec_text_font = resolve-font(sec_text_style, doc_font_fallback)
#let sec_text_size = resolve-size(sec_text_style, 9.5)
#let sec_text_weight = resolve-weight(sec_text_style, "regular")
#let sec_text_leading_val = styling.at("section_text_line_height_em", default: 0.6)
#let sec_text_leading = float(if sec_text_leading_val != none { sec_text_leading_val } else { 0.6 }) * 1em

// 4-tier vertical rhythm (line < bullet < entry < section) anchored to section_text_line_height_em
#let list_item_gap = sec_text_leading + 0.22em
#let entry_inner_gap = sec_text_leading * 0.7
#let entry_gap = sec_text_leading + 0.55em

#let sec_spacing_val = styling.at("section_spacing_em", default: 0.75)
#let sec_spacing = float(if sec_spacing_val != none { sec_spacing_val } else { 0.75 }) * 1em

#let heading_line_height_val = styling.at("heading_line_height_em", default: 0.65)
#let heading_line_height = float(if heading_line_height_val != none { heading_line_height_val } else { 0.65 }) * 1em
#let heading_style = get-elem-style(styling, "section_headings")
#let heading_font = resolve-font(heading_style, doc_font_fallback)
#let heading_size = resolve-size(heading_style, 10.5)
#let heading_weight = resolve-weight(heading_style, "bold")

#let full_name_style = get-elem-style(styling, "full_name")
#let full_name_font = resolve-font(full_name_style, doc_font_fallback)
#let full_name_size = resolve-size(full_name_style, 21.0)
#let full_name_weight = resolve-weight(full_name_style, "bold")

#let job_title_style = get-elem-style(styling, "job_title")
#let job_title_font = resolve-font(job_title_style, doc_font_fallback)
#let job_title_size = resolve-size(job_title_style, 11.0)
#let job_title_weight = resolve-weight(job_title_style, "semibold")

#let contact_style_raw = get-elem-style(styling, "contact_info")
#let contact_style = if contact_style_raw.len() > 0 { contact_style_raw } else { get-elem-style(styling, "contact_items") }
#let contact_font = resolve-font(contact_style, doc_font_fallback)
#let contact_size = resolve-size(contact_style, 8.5)
#let contact_weight = resolve-weight(contact_style, "regular")

#let clause_style = get-elem-style(styling, "clause")
#let clause_font = resolve-font(clause_style, doc_font_fallback)
#let clause_size = resolve-size(clause_style, 7.0)
#let clause_weight = resolve-weight(clause_style, "regular")

#set text(
  font: sec_text_font,
  size: sec_text_size,
  weight: sec_text_weight,
  fill: ink_body,
  lang: lang,
  hyphenate: false,
  number-type: "lining",
)
#set par(justify: false, leading: sec_text_leading, spacing: sec_text_leading)

// Localization Dictionary
#let dict = (
  pl: (
    summary: "O mnie",
    skills: "Umiejętności",
    experience: "Doświadczenie zawodowe",
    projects: "Projekty",
    education: "Edukacja",
    certificates: "Certyfikaty",
    languages: "Znajomość języków",
    trainings: "Szkolenia",
    achievements: "Osiągnięcia",
    interests: "Zainteresowania",
    present: "obecnie",
    tech_stack: "Technologie",
    portfolio: "Portfolio",
    project_link: "Link",
    clause: "Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z Rozporządzeniem Parlamentu Europejskiego i Rady (UE) 2016/679 (RODO)."
  ),
  en: (
    summary: "Professional Summary",
    skills: "Technical Skills",
    experience: "Work Experience",
    projects: "Projects",
    education: "Education",
    certificates: "Certifications",
    languages: "Languages",
    trainings: "Training & Courses",
    achievements: "Achievements",
    interests: "Interests",
    present: "Present",
    tech_stack: "Tech stack",
    portfolio: "Portfolio",
    project_link: "Link",
    clause: "I hereby consent to my personal data being processed for the purpose of the recruitment process in accordance with the General Data Protection Regulation (EU) 2016/679 (GDPR)."
  )
)
#let i18n = dict.at(lang, default: dict.at("pl"))

// Inline subtle separator helper
#let dot-sep = [#h(0.42em)#text(fill: ink_subtle)[·]#h(0.42em)]

// Helper for section headings
#let section-heading(title, sec_id: none) = [
  #v(sec_spacing + 0.45em, weak: true)
  #block(above: 0pt, below: 0pt, sticky: true)[
    #set par(leading: heading_line_height)
    #let heading_content = text(
      font: heading_font,
      size: heading_size,
      weight: heading_weight,
      fill: accent_color,
      tracking: 0.06em,
    )[#upper(title)]
    #if sec_id != none [
      #target-link("section-title:" + sec_id, heading_content)
    ] else [
      #heading_content
    ]
    #v(0.28em, weak: true)
    #line(length: 100%, stroke: 0.65pt + accent_color.lighten(25%))
  ]
  #v(0.5em, weak: true)
]

// Helper to render compact right-aligned header row without date collisions
#let entry-row(left_content, right_content) = {
  if right_content != none and right_content != "" {
    grid(
      columns: (1fr, auto),
      column-gutter: 1.4em,
      align: (left + top, right + top),
      left_content,
      box(text(size: 0.88em, weight: "medium", fill: ink_muted, number-width: "proportional", tracking: -0.01em)[#right_content]),
    )
  } else {
    left_content
  }
}

// Format date range (e.g. 2023-01  –  obecnie) with compact digits and generous spacing around dash
#let format-dates(start_date, end_date) = {
  if start_date != none and start_date != "" {
    let end_str = if end_date == "present" or end_date == "obecnie" or end_date == none or end_date == "" {
      i18n.present
    } else {
      str(end_date)
    }
    [#str(start_date)#h(0.42em)–#h(0.42em)#end_str]
  } else if end_date != none and end_date != "" {
    [#str(end_date)]
  } else {
    none
  }
}

// Resolve project link display label based on link_display_mode
#let format-project-url-label(raw_url) = {
  if link_display_mode == "label" {
    let lowered = lower(str(raw_url))
    if lowered.contains("github.com") {
      "GitHub"
    } else if lowered.contains("gitlab.com") {
      "GitLab"
    } else {
      i18n.project_link
    }
  } else {
    clean-url-label(raw_url)
  }
}

// Build contact items list (with inline icons, underlined web links, clickable in PDF)
#let primary_contact_items = ()
#let link_contact_items = ()
#if type(contact) == dictionary {
  let email_val = contact.at("email", default: none)
  if email_val != none and email_val != "" {
    primary_contact_items.push(box(smart-link("mailto:" + str(email_val).trim(), "header:email", [#icon_mail#h(0.32em)#email_val])))
  }
  let phone_val = contact.at("phone", default: none)
  if phone_val != none and phone_val != "" {
    let tel_href = "tel:" + str(phone_val).trim().replace(" ", "")
    primary_contact_items.push(box(smart-link(tel_href, "header:phone", [#icon_phone#h(0.32em)#phone_val])))
  }
  let loc_val = contact.at("location", default: none)
  if loc_val != none and loc_val != "" {
    primary_contact_items.push(box(target-link("header:location", [#icon_location#h(0.32em)#loc_val])))
  }
  let linkedin_val = contact.at("linkedin", default: none)
  if linkedin_val != none and linkedin_val != "" {
    let label_str = if link_display_mode == "label" { "LinkedIn" } else { clean-url-label(linkedin_val) }
    link_contact_items.push(box(smart-link(ensure-href(linkedin_val), "header:linkedin", [#icon_linkedin#h(0.32em)#underline(offset: 1.8pt, stroke: 0.45pt + ink_secondary)[#label_str]])))
  }
  let github_val = contact.at("github", default: none)
  if github_val != none and github_val != "" {
    let label_str = if link_display_mode == "label" { "GitHub" } else { clean-url-label(github_val) }
    link_contact_items.push(box(smart-link(ensure-href(github_val), "header:github", [#icon_github#h(0.32em)#underline(offset: 1.8pt, stroke: 0.45pt + ink_secondary)[#label_str]])))
  }
  let portfolio_val = contact.at("portfolio", default: none)
  if portfolio_val != none and portfolio_val != "" {
    let label_str = if link_display_mode == "label" { i18n.portfolio } else { clean-url-label(portfolio_val) }
    link_contact_items.push(box(smart-link(ensure-href(portfolio_val), "header:portfolio", [#icon_globe#h(0.32em)#underline(offset: 1.8pt, stroke: 0.45pt + ink_secondary)[#label_str]])))
  }
}
#let all_contact_items = primary_contact_items + link_contact_items
#let split_contact_rows = (
  link_display_mode == "url"
    and primary_contact_items.len() > 0
    and link_contact_items.len() > 0
    and all_contact_items.len() > 4
)

// ---------------- HEADER ----------------
#if not section_only [
  #align(center)[
    #block(above: 0pt, below: 0pt)[
      #text(
        font: full_name_font,
        size: full_name_size,
        weight: full_name_weight,
        fill: ink_primary,
        tracking: -0.015em,
      )[#target-link("header:full_name", full_name)]
    ]
    #if job_title != none and job_title != "" [
      #v(0.52em, weak: true)
      #block(above: 0pt, below: 0pt)[
        #text(
          font: job_title_font,
          size: job_title_size,
          weight: job_title_weight,
          fill: accent_color,
        )[#target-link("header:job_title", job_title)]
      ]
    ]
    #if all_contact_items.len() > 0 [
      #v(0.65em, weak: true)
      #set par(leading: 0.58em)
      #text(
        font: contact_font,
        size: contact_size,
        weight: contact_weight,
        fill: ink_secondary,
      )[
        #if split_contact_rows [
          #primary_contact_items.join(dot-sep)\
          #v(0.28em, weak: true)
          #link_contact_items.join(dot-sep)
        ] else [
          #all_contact_items.join(dot-sep)
        ]
      ]
    ]
  ]

  #v(0.6em)
]

// ---------------- DYNAMIC SECTIONS ----------------
#let sections_raw = cv_data.at("sections", default: ())
#let sections = if type(sections_raw) == array { sections_raw } else { () }

#for (sec_idx, sec) in sections.enumerate() [
  #let sec_id_raw = sec.at("id", default: none)
  #let sec_id = if sec_id_raw != none and sec_id_raw != "" { str(sec_id_raw) } else { str(sec_idx) }
  #let sec_type = sec.at("type", default: sec.at("id", default: "generic"))
  #let sec_title = sec.at("title", default: i18n.at(sec_type, default: upper(sec_type)))

  #if sec_type == "summary" [
    #let summary_text = sec.at("content", default: sec.at("text", default: sec.at("summary", default: "")))
    #if summary_text != "" and summary_text != none [
      #section-heading(sec_title, sec_id: sec_id)
      #target-link("section-field:" + sec_id + ":content")[#block(width: 100%, above: 0pt, below: 0pt)[#summary_text]]
    ]
  ] else if sec_type == "skills" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #set par(leading: sec_text_leading * 0.85)
      #for (item_idx, item) in items.enumerate() [
        #if item_idx > 0 [
          #v(list_item_gap * 0.78, weak: true)
        ]
        #target-link("section-item:" + sec_id + ":" + str(item_idx))[
          #block(width: 100%, above: 0pt, below: 0pt)[
            #if type(item) == dictionary [
              #let cat = item.at("category", default: item.at("name", default: ""))
              #let skill_list = item.at("skills", default: item.at("items", default: ()))
              #let skills_str = if type(skill_list) == array { skill_list.join(", ") } else { str(skill_list) }
              #if cat != "" [
                #text(weight: "semibold", fill: ink_primary)[#cat:] #skills_str
              ] else [
                #skills_str
              ]
            ] else [
              #item
            ]
          ]
        ]
      ]
    ] else if type(items) == str [
      #target-link("section-field:" + sec_id + ":content")[#block(width: 100%, above: 0pt, below: 0pt)[#items]]
    ]
  ] else if sec_type == "experience" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #set list(
        marker: text(fill: accent_color.lighten(15%), size: 0.85em)[•],
        indent: 0.15em,
        body-indent: 0.5em,
        spacing: list_item_gap,
      )
      #for (exp_idx, exp) in items.enumerate() [
        #if exp_idx > 0 [
          #v(entry_gap, weak: true)
        ]
        #if type(exp) == dictionary [
          #let pos = exp.at("position", default: exp.at("role", default: ""))
          #let comp = exp.at("company", default: "")
          #let loc = exp.at("location", default: "")
          #let s_date = exp.at("start_date", default: "")
          #let e_date = exp.at("end_date", default: "")
          #let date_str = format-dates(s_date, e_date)
          #let highlights = exp.at("highlights", default: exp.at("description", default: ()))

          #target-link("section-item:" + sec_id + ":" + str(exp_idx))[
            #block(width: 100%, above: 0pt, below: 0pt)[
              #block(width: 100%, above: 0pt, below: 0pt, sticky: true)[
                #entry-row(text(weight: "bold", fill: ink_primary)[#pos], date_str)
                #if comp != "" or loc != "" [
                  #v(0.36em, weak: true)
                  #text(size: 0.94em)[
                    #if comp != "" [#text(weight: "medium", fill: ink_secondary)[#comp]]#if comp != "" and loc != "" [#dot-sep]#if loc != "" [#text(style: "italic", fill: ink_muted)[#loc]]
                  ]
                ]
              ]
              #if type(highlights) == array and highlights.len() > 0 [
                #v(entry_inner_gap + 0.12em, weak: true)
                #for h_item in highlights [
                  - #h_item
                ]
              ] else if type(highlights) == str and highlights != "" [
                #v(entry_inner_gap + 0.12em, weak: true)
                - #highlights
              ]
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(exp_idx))[
            #block(width: 100%, above: 0pt, below: 0pt)[#str(exp)]
          ]
        ]
      ]
    ]
  ] else if sec_type == "projects" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #for (proj_idx, proj) in items.enumerate() [
        #if proj_idx > 0 [
          #v(entry_gap, weak: true)
        ]
        #if type(proj) == dictionary [
          #let name = proj.at("name", default: proj.at("title", default: ""))
          #let role = proj.at("role", default: "")
          #let url = proj.at("url", default: "")
          #let s_date = proj.at("start_date", default: "")
          #let e_date = proj.at("end_date", default: "")
          #let date_str = format-dates(s_date, e_date)
          #let desc = proj.at("description", default: "")
          #let techs = proj.at("technologies", default: proj.at("skills", default: ()))
          #let tech_str = if type(techs) == array { techs.join(", ") } else { str(techs) }

          #target-link("section-item:" + sec_id + ":" + str(proj_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #let proj_url_badge = if url != "" {
                let lowered = lower(str(url))
                let proj_icon = if lowered.contains("github.com") {
                  icon_github_colored(accent_color_str)
                } else {
                  icon_ext(accent_color_str)
                }
                box(pdf-link(ensure-href(url), [#proj_icon#h(0.26em)#text(size: 0.9em, fill: accent_color)[#underline(offset: 1.8pt, stroke: 0.45pt + accent_color)[#format-project-url-label(url)]]]))
              } else {
                none
              }
              #if link_display_mode == "url" and proj_url_badge != none [
                #entry-row(text(weight: "bold", fill: ink_primary)[#name], date_str)
                #v(0.28em, weak: true)
                #if role != "" [#text(size: 0.94em, weight: "medium", fill: ink_secondary)[#role]#dot-sep]#proj_url_badge
              ] else [
                #let proj_header = [
                  #text(weight: "bold", fill: ink_primary)[#name]#if role != "" [#dot-sep#text(weight: "medium", fill: ink_secondary)[#role]]#if proj_url_badge != none [#dot-sep#proj_url_badge]
                ]
                #entry-row(proj_header, date_str)
              ]
              #if desc != "" [
                #v(entry_inner_gap, weak: true)
                #desc
              ]
              #if tech_str != "" [
                #v(entry_inner_gap + 0.16em, weak: true)
                #text(size: 0.9em, fill: ink_secondary)[#text(weight: "semibold", fill: ink_primary)[#i18n.tech_stack:] #tech_str]
              ]
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(proj_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[#str(proj)]
          ]
        ]
      ]
    ]
  ] else if sec_type == "education" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #for (edu_idx, edu) in items.enumerate() [
        #if edu_idx > 0 [
          #v(entry_gap * 0.85, weak: true)
        ]
        #if type(edu) == dictionary [
          #let inst = edu.at("institution", default: edu.at("school", default: ""))
          #let deg = edu.at("degree", default: "")
          #let field = edu.at("field_of_study", default: edu.at("field", default: ""))
          #let s_date = edu.at("start_date", default: "")
          #let e_date = edu.at("end_date", default: "")
          #let date_str = format-dates(s_date, e_date)
          #let has_details = field != "" or inst != ""

          #target-link("section-item:" + sec_id + ":" + str(edu_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #let details_content = text(size: 0.92em, fill: ink_secondary)[
                #if field != "" [#field]#if field != "" and inst != "" [#dot-sep]#if inst != "" [#inst]
              ]
              #let edu_info = if deg != "" and has_details {
                stack(
                  dir: ttb,
                  spacing: 0.38em,
                  text(weight: "bold", fill: ink_primary)[#deg],
                  details_content,
                )
              } else if deg != "" {
                text(weight: "bold", fill: ink_primary)[#deg]
              } else {
                details_content
              }
              #entry-row(edu_info, date_str)
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(edu_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[#str(edu)]
          ]
        ]
      ]
    ]
  ] else if sec_type == "certificates" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #for (cert_idx, cert) in items.enumerate() [
        #if cert_idx > 0 [
          #v(entry_gap * 0.8, weak: true)
        ]
        #if type(cert) == dictionary [
          #let name = cert.at("name", default: cert.at("title", default: ""))
          #let issuer = cert.at("issuer", default: "")
          #let i_date = cert.at("issue_date", default: cert.at("date", default: ""))

          #target-link("section-item:" + sec_id + ":" + str(cert_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #let cert_info = if issuer != "" {
                stack(
                  dir: ttb,
                  spacing: 0.38em,
                  text(weight: "bold", fill: ink_primary)[#name],
                  text(size: 0.92em, fill: ink_secondary)[#issuer],
                )
              } else {
                text(weight: "bold", fill: ink_primary)[#name]
              }
              #entry-row(cert_info, i_date)
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(cert_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #str(cert)
            ]
          ]
        ]
      ]
    ]
  ] else if sec_type == "languages" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #block(width: 100%, above: 0pt, below: 0pt)[
        #for (lang_idx, lang_item) in items.enumerate() [
          #if lang_idx > 0 [#h(0.55em)#text(fill: ink_subtle)[·]#h(0.55em)]
          #if type(lang_item) == dictionary [
            #let l_name = lang_item.at("name", default: lang_item.at("language", default: ""))
            #let l_level = lang_item.at("level", default: lang_item.at("proficiency", default: ""))
            #box(target-link("section-item:" + sec_id + ":" + str(lang_idx))[#text(weight: "semibold", fill: ink_primary)[#l_name]#if l_level != "" [ #text(fill: ink_secondary)[– #l_level]]])
          ] else [
            #box(target-link("section-item:" + sec_id + ":" + str(lang_idx))[#str(lang_item)])
          ]
        ]
      ]
    ]
  ] else if sec_type == "trainings" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #for (trn_idx, trn) in items.enumerate() [
        #if trn_idx > 0 [
          #v(entry_gap * 0.85, weak: true)
        ]
        #if type(trn) == dictionary [
          #let t_name = trn.at("name", default: trn.at("title", default: ""))
          #let t_org = trn.at("organizer", default: trn.at("provider", default: trn.at("issuer", default: "")))
          #let t_date = trn.at("date", default: trn.at("completion_date", default: ""))
          #let t_desc = trn.at("description", default: "")

          #target-link("section-item:" + sec_id + ":" + str(trn_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #let trn_info = if t_org != "" {
                stack(
                  dir: ttb,
                  spacing: 0.36em,
                  text(weight: "bold", fill: ink_primary)[#t_name],
                  text(size: 0.92em, fill: ink_secondary)[#t_org],
                )
              } else {
                text(weight: "bold", fill: ink_primary)[#t_name]
              }
              #entry-row(trn_info, t_date)
              #if t_desc != "" [
                #v(entry_inner_gap, weak: true)
                #text(size: 0.92em, fill: ink_secondary)[#t_desc]
              ]
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(trn_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #str(trn)
            ]
          ]
        ]
      ]
    ]
  ] else if sec_type == "achievements" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array [
      #for (ach_idx, ach) in items.enumerate() [
        #if ach_idx > 0 [
          #v(entry_gap * 0.85, weak: true)
        ]
        #if type(ach) == dictionary [
          #let a_title = ach.at("title", default: ach.at("name", default: ""))
          #let a_issuer = ach.at("issuer", default: ach.at("organization", default: ""))
          #let a_date = ach.at("date", default: "")
          #let a_desc = ach.at("description", default: "")

          #target-link("section-item:" + sec_id + ":" + str(ach_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #let ach_info = if a_issuer != "" {
                stack(
                  dir: ttb,
                  spacing: 0.36em,
                  text(weight: "bold", fill: ink_primary)[#a_title],
                  text(size: 0.92em, fill: ink_secondary)[#a_issuer],
                )
              } else {
                text(weight: "bold", fill: ink_primary)[#a_title]
              }
              #entry-row(ach_info, a_date)
              #if a_desc != "" [
                #v(entry_inner_gap, weak: true)
                #text(size: 0.92em, fill: ink_secondary)[#a_desc]
              ]
            ]
          ]
        ] else [
          #target-link("section-item:" + sec_id + ":" + str(ach_idx))[
            #block(width: 100%, above: 0pt, below: 0pt, breakable: false)[
              #str(ach)
            ]
          ]
        ]
      ]
    ]
  ] else if sec_type == "interests" [
    #let items = sec.at("items", default: ())
    #section-heading(sec_title, sec_id: sec_id)
    #if type(items) == array and items.len() > 0 [
      #target-link("section-field:" + sec_id + ":content")[
        #block(width: 100%, above: 0pt, below: 0pt)[
          #items.map(str).join(dot-sep)
        ]
      ]
    ]
  ] else if sec_type == "pagebreak" [
    #pagebreak()
  ] else if sec_type == "clause" [
    #let custom_clause = sec.at("content", default: sec.at("text", default: i18n.clause))
    #v(1.0em)
    #align(bottom + center)[
      #set par(leading: 0.52em)
      #text(
        font: clause_font,
        size: clause_size,
        weight: clause_weight,
        fill: ink_muted,
      )[
        #target-link("section-field:" + sec_id + ":content")[
          #block(width: 100%, above: 0pt, below: 0pt)[#custom_clause]
        ]
      ]
    ]
  ] else [
    #section-heading(sec_title, sec_id: sec_id)
    #let content = sec.at("content", default: sec.at("text", default: none))
    #let items = sec.at("items", default: none)
    #if content != none or type(items) == array [
      #set list(
        marker: text(fill: accent_color.lighten(15%), size: 0.85em)[•],
        indent: 0.15em,
        body-indent: 0.5em,
        spacing: list_item_gap,
      )
      #target-link("section-field:" + sec_id + ":content")[
        #block(width: 100%, above: 0pt, below: 0pt)[
          #if content != none [
            #content
          ]
          #if type(items) == array and items.len() > 0 [
            #if content != none [
              #v(entry_inner_gap, weak: true)
            ]
            #for item in items [
              - #if type(item) == dictionary { item.at("title", default: str(item)) } else { str(item) }
            ]
          ]
        ]
      ]
    ]
  ]
]
