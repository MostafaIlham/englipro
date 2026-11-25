/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ep: {
          bg:            '#1a1612',
          surface:       '#231e18',
          raised:        '#2d2620',
          accent:        '#c9933a',
          'accent-light':'#e8b56a',
          primary:       '#f0e8d8',
          muted:         '#8a7d6b',
          success:       '#4caf7d',
          error:         '#e05c5c',
        },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        bengali: ['"Noto Sans Bengali"', 'sans-serif'],
        body:    ['ui-serif', 'Georgia', '"Times New Roman"', 'serif'],
        ui:      ['ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
      },
      borderRadius: {
        card: '12px',
        btn:  '8px',
      },
      animation: {
        'slide-up': 'slideUp 0.28s ease-out',
        'fade-in':  'fadeIn 0.2s ease-out',
      },
      keyframes: {
        slideUp: {
          '0%':   { transform: 'translateY(14px)', opacity: '0' },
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
