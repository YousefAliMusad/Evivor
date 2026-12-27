import type { TextStyle } from 'react-native';

export const colors = {
  deepTeal: '#0E3B3B',
  deepTealRaised: '#154747',
  teal: '#145B57',
  tealSoft: '#2C7A72',
  mint: '#9FE3CB',
  mintSoft: '#DDF2E8',
  mintFaint: '#EEF8F3',
  ivory: '#FAF7F0',
  ivoryDeep: '#F3EEE3',
  surface: '#FFFFFF',
  border: '#E7E1D6',
  divider: '#EEEAE2',
  ink: '#122A29',
  muted: '#55706B',
  subtle: '#7A8E89',
  critical: '#B8452F',
  criticalDeep: '#8F3322',
  criticalSoft: '#FBE9E3',
  warning: '#7A5410',
  warningSoft: '#FBF1DC',
  success: '#25705A',
  successSoft: '#E3F3EC',
  neutralSoft: '#F1EFE9',
  white: '#FFFFFF',
  onDeep: 'rgba(255, 255, 255, 0.92)',
  onDeepMuted: 'rgba(255, 255, 255, 0.62)',
  onDeepLine: 'rgba(255, 255, 255, 0.14)',
  overlay: 'rgba(250, 247, 240, 0.9)',
} as const;

export const fonts = {
  regular: 'ReadexPro_400Regular',
  medium: 'ReadexPro_500Medium',
  bold: 'ReadexPro_700Bold',
} as const;

// Arabic needs tall line boxes; letterSpacing is never used because it breaks letter joining.
export const typeScale = {
  display: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 44 },
  title: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 34 },
  heading: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 27 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 25 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 25 },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 21 },
  caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 19 },
  overline: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 },
  metric: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 38 },
  elderDisplay: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 50 },
  elderTitle: { fontFamily: fonts.bold, fontSize: 25, lineHeight: 38 },
  elderBody: { fontFamily: fonts.medium, fontSize: 20, lineHeight: 32 },
  elderAction: { fontFamily: fonts.bold, fontSize: 21, lineHeight: 32 },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof typeScale;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  xxl: 32,
  pill: 999,
} as const;

export const layout = {
  screenPadding: 20,
  elderPadding: 24,
  contentGap: 16,
  maxContentWidth: 720,
  minTouch: 48,
  elderTouch: 64,
} as const;

export const motion = {
  quick: 160,
  gentle: 260,
} as const;

export const cardShadow = {
  elevation: 2,
  shadowColor: '#1A3A36',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
} as const;
