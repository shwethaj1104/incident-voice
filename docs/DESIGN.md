# Design system

White/steel-blue operations workspace with a midnight topology canvas. Manrope headings and DM Sans interface text are bundled locally. The metals dashboard uses warm gold and cool silver material accents without prices or investment claims. CSS tokens control both light and dark surfaces.

## Reference map

- https://dribbble.com/shots/27892406-Atrium-Delegate-by-voice-AI-Voice-Assistant-Dashboard — visible actions beside voice conversation.
- https://dribbble.com/shots/25793907-Incident-Dashboard-UI — incident hierarchy and service grouping.
- https://dribbble.com/shots/24979996-Incidents-Page-Re-design-for-Economize — relationship between findings and recovery.

Original composition; no borrowed artwork or full layout replication. Material bar illustrations are abstract CSS ornament, not representations of purchasable inventory.

## Motion and interaction

Short control feedback, entering conversation messages, animated topology edges when traffic exists, and microphone input waveform driven by measured amplitude. Thinking has a distinct animation; no invented audio waveform while idle. Reduced-motion disables loops and transitions. Modal focus management comes from Radix; every icon action has a label. Inline draft edits retain failed input; status and errors include words, not color alone. Mobile stacks the investigation workspace and keeps tables horizontally scrollable.

## Application controls

Visible select menus are custom Radix Select popovers with shared surface tokens, icons, checked rows, collision-aware positioning, keyboard navigation and typeahead. The library's visually hidden form bridge is not a visible native picker. Confirmations use shared Radix dialogs with focus restoration, disabled dismissal while an action is pending, and inline outcome/error states. Browser confirm/alert/prompt APIs are not used.

The metals context label appears once beside the page title. The shared topbar omits the Local Lab badge and the sidebar omits Connections; settings remain available through the topbar icon.
