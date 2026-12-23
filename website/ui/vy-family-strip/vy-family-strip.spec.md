# vy-family-strip
Purpose: show the tools of one family as cards, with the current site marked.
HTML inside: <ul>, <li>, <a>, <span>, <b>
Attributes: current (string, empty = no tool marked); tools (JSON list of { id, name, summary, href }, empty = no cards)
Events: none
Slots: none
States: default, hover and focus-visible on the links; the current tool is a plain card with aria-current
Keyboard: Tab reaches each link; Enter follows it; the current tool is not a link
Accessibility: a list of links; the current tool says "(this site)" and has aria-current="true"
Tokens: --w-space-1, --w-space-3, --w-space-4, --w-text-subtle, --w-primary
