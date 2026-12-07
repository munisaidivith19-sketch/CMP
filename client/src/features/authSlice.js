import { createSlice } from '@reduxjs/toolkit';
import { sessionId } from '../utils/chatSession';

const initialState = {
  generation: 0,
  user: null,
  accessToken: null,
  // Seconds of inactivity after which the server ends this web session, or
  // null when the rule does not apply (exempt roles). Drives the UX timer only.
  idleTimeoutSec: null,
  ready: false, // true once the initial session check has finished
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials(state, { payload }) {
      if (state.user?._id !== payload.user?._id || sessionId(state.accessToken) !== sessionId(payload.accessToken)) state.generation++;
      state.user = payload.user;
      state.accessToken = payload.accessToken;
      state.idleTimeoutSec = payload.idleTimeoutSec ?? null;
    },
    setUser(state, { payload }) {
      state.user = payload;
    },
    loggedOut(state) {
      state.generation++;
      state.user = null;
      state.accessToken = null;
      state.idleTimeoutSec = null;
    },
    sessionChecked(state) {
      state.ready = true;
    },
  },
});

export const { setCredentials, setUser, loggedOut, sessionChecked } = authSlice.actions;
export default authSlice.reducer;

export const selectUser = (s) => s.auth.user;
export const selectRole = (s) => s.auth.user?.role;
export const selectIsModerator = (s) => ['admin', 'faculty'].includes(s.auth.user?.role);
