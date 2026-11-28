/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ep: {
          brand:         '#08543F', // Deep emerald hero green
          'brand-hover': '#064030',
          'brand-subtle':'#E8F5EE', // Soft emerald tint
          lime:          '#C6F36B', // Crisp lime CTA pill
          'lime-soft':   '#DCF69A', // Soft lime Bento card
          'dark-pill':   '#11231D', // Floating dark nav pill
          amber:         '#FFD466', // Warm amber streak card
          red:           '#F0483E', // Accent red
          ink:           '#11231D', // Deep forest ink
          bg:            '#FAF9F5', // Warm paper background
          surface:       '#FFFFFF', // Pure white cards
          border:        '#EAE6DC', // Soft paper border
          primary:       '#11231D',
          secondary:     '#33413B',
          muted:         '#64746E',
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', '"Noto Sans"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
        serif:   ['"Literata"', 'Georgia', '"Noto Sans"', '"Noto Sans Bengali"', 'serif'],
        bengali: ['"Noto Sans Bengali"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        body:    ['"Literata"', 'Georgia', '"Noto Sans"', '"Noto Sans Bengali"', 'serif'],
        ui:      ['"Plus Jakarta Sans"', '"Noto Sans"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '20px',
        btn:  '12px',
        pill: '9999px',
      },
      boxShadow: {
        'soft': '0 4px 20px -2px rgba(10, 92, 70, 0.06), 0 2px 6px -1px rgba(10, 92, 70, 0.03)',
        'card-hover': '0 10px 25px -4px rgba(10, 92, 70, 0.12), 0 4px 10px -2px rgba(10, 92, 70, 0.05)',
      },
      animation: {
        'slide-up': 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'fade-in':  'fadeIn 0.25s ease-out',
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
