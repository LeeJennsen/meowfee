# Tool pages: the navigation standard

Every Life tool (Money, Water, Habits, …) is built from `static/js/ui/kit.js`
(styles in `static/css/kit.css`). The kit file's header has the API and a
step-by-step recipe for converting a tool. This note says why the rules are what
they are.

## What we found

- **Material 3 tabs** group sibling views at the same level of hierarchy. Fixed
  tabs suit a small, known number of destinations; scrollable tabs are for many or
  variable counts. Segmented buttons are for picking an option, switching a view or
  sorting, not for moving between places.
- **Apple HIG segmented controls** recommend about five segments on iPhone
  (five to seven on wide layouts), equal widths, and using them to switch views of
  the same thing. Deeper content is reached through a hierarchical (drill-in) list
  with a back button.
- **NN/g, "Tabs, used right"**: one row of tabs only (multiple rows jump around and
  break spatial memory), the selected tab must be unmistakable, and tabs sit
  directly above the content they control. If the tabs don't fit, simplify.
- **Finance apps** (Monzo, YNAB, Copilot) keep four or five top-level places
  (home/overview, transactions, budget or categories, accounts) and move the rest
  one level down; Monzo's redesign was largely about un-burying screens that had
  been hidden too deep. Copilot lets people choose their tabs.
- **Hub and spoke**: a list of destinations, each opening a page that returns to
  the list, works well on phones when there are many destinations of equal weight.

## What we do

1. The global top bar is the tool's title and back arrow. No second title bar,
   prev/next arrows or a grid behind the title.
2. One tab bar per tool (`toolPage`): up to four sections plus **More**. The first
   tab is the tool's home. With five or fewer sections, they are all tabs.
3. **More** is a hub: grouped rows (icon, name, one line, chevron). A section
   opened from More shows a small "‹ More" crumb and its own heading.
4. Every section has a URL (`#/<section>/<tool>/<page>`, e.g. `#/wellbeing/water/history`). Tabs are lateral (they
   replace history; leaving home and pressing Back returns home). Opening a
   section from More or from a link inside a page pushes history, so Back
   returns there with the scroll position you left.
5. Switching views of the same data inside a section is a segmented control
   (2–5 options). Long lists of filter values are selects, folded in a disclosure.
6. One primary action per page: a labelled button at the bottom right. Other
   actions sit in a card's header or on a row.
7. Secondary detail is folded (`disclosure`), not moved to another page.
8. Every icon in a tool goes through `kicon()` so it follows Settings → Appearance
   → Icons (line, soft colour, classic emoji). Emoji the user chose (a category, a
   goal) are content and stay as they are. Headings and buttons carry no emoji.

## Sources

- Material Design, Tabs: https://m3.material.io/components/tabs/guidelines
- Material Design, Segmented buttons: https://m3.material.io/components/segmented-buttons/guidelines
- Apple HIG, Segmented controls: https://developer.apple.com/design/human-interface-guidelines/segmented-controls
- NN/g, Tabs, used right: https://www.nngroup.com/articles/tabs-used-right/
- Monzo community, the new app navigation: https://community.monzo.com/t/were-working-on-a-new-look-for-the-monzo-app/65333
- Designli, how Copilot is designed: https://designli.co/blog/how-the-app-copilot-is-designed-to-help-users-keep-track-of-their-money
