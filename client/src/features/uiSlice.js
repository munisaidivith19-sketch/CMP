import { createSlice } from '@reduxjs/toolkit';

function readTheme() {
  try {
    const saved = localStorage.getItem('cc-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    /* storage unavailable */
  }
  return 'dark'; // dark by default until the user picks light
}

const uiSlice = createSlice({
  name: 'ui',
  // maintenance: the server's maintenance message while the platform is not in
  // normal mode (set from any 503 MAINTENANCE answer), else null.
  // sidebarOpen: opened with the menu button; sidebarPeek: opened by the mouse at
  // the screen's left edge. The layout makes room for it while either is set.
  initialState: { theme: readTheme(), sidebarOpen: false, sidebarPeek: false, maintenance: null },
  reducers: {
    setMaintenance(state, { payload }) {
      state.maintenance = payload || null;
    },
    toggleTheme(state) {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('cc-theme', state.theme);
      } catch {
        /* ignore */
      }
    },
    setSidebar(state, { payload }) {
      state.sidebarOpen = payload;
    },
    setSidebarPeek(state, { payload }) {
      state.sidebarPeek = payload;
    },
  },
});

export const { toggleTheme, setSidebar, setSidebarPeek, setMaintenance } = uiSlice.actions;
/** The sidebar is on screen (either way it was opened). */
export const selectSidebarVisible = (s) => s.ui.sidebarOpen || s.ui.sidebarPeek;
export default uiSlice.reducer;
