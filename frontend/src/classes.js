// One colour per defect class, used by boxes, list dots, chips and charts.
// Values come from design/ui_mockps/README.md (checked for colour-blind separation).
export const CLASS_COLORS = {
  crazing: '#E5484D',
  inclusion: '#3E63DD',
  patches: '#E5600F',
  pitted_surface: '#8E4EC6',
  'rolled-in_scale': '#30A46C',
  scratches: '#D6A100',
}

export const colorFor = (name) => CLASS_COLORS[name] ?? '#475569'

// Names for people. The snake_case names stay in code and API data only.
export const DISPLAY_NAMES = {
  crazing: 'Crazing',
  inclusion: 'Inclusion',
  patches: 'Patches',
  pitted_surface: 'Pitted surface',
  'rolled-in_scale': 'Rolled-in scale',
  scratches: 'Scratches',
}

export const displayName = (name) => DISPLAY_NAMES[name] ?? name

// One-line plain-language description per class (shown under the example images).
export const CLASS_DESCRIPTIONS = {
  crazing: 'Network of fine surface cracks',
  inclusion: 'Foreign particles pressed into the surface',
  patches: 'Irregular darker areas',
  pitted_surface: 'Small pits spread over the surface',
  'rolled-in_scale': 'Oxide scale rolled into the steel',
  scratches: 'Long lines from sliding contact',
}

// Chat screen: the cut-off used for the boxes and counts shown with a chat (same as the Inspect default).
export const CHAT_CONF = 0.25

// Detection screen settings (design choices, not measurements).
export const UNCERTAIN_BELOW = 0.35 // below this confidence a detection is called low-confidence (drawn dashed)
export const WEAK_RECALL = 0.6 // classes the model finds less often than this get a warning

// Example images (copied from the NEU-DET test split into public/examples/)
export const EXAMPLES = Object.keys(CLASS_COLORS).map((name) => ({
  name,
  url: `/examples/${name}.jpg`,
}))

export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/bmp']
export const MAX_BYTES = 5 * 1024 * 1024 // same limit as the backend
