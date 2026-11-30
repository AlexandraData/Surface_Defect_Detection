// Colours, axis styles and number formats shared by the Analytics charts.
// The rules come from the data-viz guide (see DEV.md, Step 13): categorical colours in a fixed order,
// a hairline recessive grid, and text in ink colours (never in a series colour).

// Categorical slots 1-3 of the validated default palette (light mode, 3 series maximum per chart).
export const COLORS = {
  s1: '#2a78d6', // blue
  s2: '#eb6834', // orange
  s3: '#1baf7a', // aqua
  surface: '#fcfcfb',
  ink: '#0b0b0b',
  ink2: '#52514e',
  muted: '#898781',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  hover: 'rgba(11, 11, 11, 0.05)',
}

// The three outcomes of a real defect (stacked bar). "Wrong class" is brown on purpose: purple, orange etc.
// already mean a defect class on this page.
export const OUTCOME_COLORS = { found: '#3b4450', missed: '#d3d8de', wrong: '#9a5b1f' }

// One-hue sequential ramp (blue, light to dark) for magnitude: the heatmap.
export const SEQUENTIAL = ['#cde2fb', '#b7d3f6', '#9ec5f4', '#86b6ef', '#6da7ec', '#5598e7', '#3987e5', '#2a78d6', '#256abf', '#1c5cab', '#184f95', '#104281', '#0d366b']

export const AXIS_TICK = { fill: COLORS.ink2, fontSize: 12 }
export const AXIS_LINE = { stroke: COLORS.axis }

export const pct = (fraction, digits = 0) => `${(fraction * 100).toFixed(digits)}%`
export const num = (value, digits = 3) => Number(value).toFixed(digits)

// Fade rows that are not the focused class (focus === 'all' fades nothing).
export const fadeUnless = (focus, name) => (focus === 'all' || focus === name ? 1 : 0.3)
