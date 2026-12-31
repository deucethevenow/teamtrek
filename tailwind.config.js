/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './*.{ts,tsx}', './components/**/*.tsx'],
  theme: { extend: {
    colors: { sky: { DEFAULT: '#25b9ea', deep: '#0e86b4', pale: '#e6f7fd' }, navy: '#132a63', track: { DEFAULT: '#e8503a', deep: '#c93e2a', pale: '#fdece9' }, gold: { DEFAULT: '#ffc72c', deep: '#f3a712', pale: '#fff6d9' } },
    fontFamily: { sans: ['Barlow', 'system-ui', 'sans-serif'], display: ['"Barlow Condensed"', '"Arial Narrow"', 'sans-serif'] },
  } },
  plugins: [],
};
