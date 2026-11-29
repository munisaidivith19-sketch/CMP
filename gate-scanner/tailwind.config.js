// The Gate Scanner's own design tokens (Tailwind 3). Surfaces and text are CSS
// variables (src/styles.css) so light and dark are one set of class names.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['ui-monospace', 'Cascadia Mono', 'Consolas', 'monospace'],
      },
      colors: {
        // Semantic surfaces / text.
        canvas: v('canvas'),
        surface: v('surface'),
        raised: v('raised'),
        line: v('line'),
        fg: v('fg'),
        // Kept for existing class names (text-ink-soft …).
        ink: { DEFAULT: v('fg'), soft: v('fg-soft'), muted: v('fg-muted') },
        // Brand accent: indigo (status colours stay emerald / rose / amber / sky).
        primary: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
        },
      },
      borderRadius: { xl: '0.75rem', '2xl': '1rem' },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.06), 0 1px 1px rgb(15 23 42 / 0.04)',
        pop: '0 12px 32px -12px rgb(15 23 42 / 0.35)',
      },
      keyframes: {
        'result-in': { '0%': { opacity: 0, transform: 'scale(0.985)' }, '100%': { opacity: 1, transform: 'scale(1)' } },
        'row-in': { '0%': { opacity: 0, transform: 'translateY(-4px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
      },
      animation: {
        'result-in': 'result-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'row-in': 'row-in 160ms ease-out',
      },
    },
  },
  plugins: [],
};
