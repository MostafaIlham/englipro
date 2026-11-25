/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ep: {
          bg:            'var(--ep-bg)',
          surface:       'var(--ep-surface)',
          raised:        'var(--ep-raised)',
          border:        'var(--ep-border)',
          accent:        'var(--ep-accent)',
          'accent-hover':'var(--ep-accent-hover)',
          'accent-subtle':'var(--ep-accent-subtle)',
          primary:       'var(--ep-primary)',
          secondary:     'var(--ep-secondary)',
          muted:         'var(--ep-muted)',
          success:       'var(--ep-success)',
          error:         'var(--ep-error)',
        },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        bengali: ['"Noto Sans Bengali"', 'sans-serif'],
        body:    ['Georgia', '"Times New Roman"', 'ui-serif', 'serif'],
        ui:      ['ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      borderRadius: {
        card: '14px',
        btn:  '10px',
      },
      animation: {
        'slide-up': 'slideUp 0.28s ease-out',
        'fade-in':  'fadeIn 0.2s ease-out',
      },
      keyframes: {
        slideUp: {
          '0%':   { transform: 'translateY(12px)', opacity: '0' },
          '100%': { transform: 'translateY(0)',     opacity: '1' },
        },
        fadeIn: {
          '0%':   { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
}
