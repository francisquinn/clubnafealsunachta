import { createEvent, updateEvent, getChapters, getVenues, getEventLive } from './events';
import { createPost, updatePost } from './posts';
import { createBook, updateBook } from './books';
import { createTopic, updateTopic, deleteTopic, approveTopic, rejectTopic } from './topics';
import { createMember } from './members';
import { signup } from './signup';
import { changePassword } from './changePassword';
import { requestPasswordReset, resetPassword } from './passwordReset';
import { updateUsername } from './updateUsername';
import { joinChapter, leaveChapter, getChapterMembership, setChapterEmails } from './chapterMembers';
import { getEventRsvps, setEventRsvp } from './rsvps';
import { uploadAvatar } from './avatar';
import { deleteAccount } from './deleteAccount';
import { resendVerification } from './resendVerification';
import { requestEmailChange } from './changeEmail';
import { requestAccountDeletion, confirmAccountDeletion } from './deleteAccountLink';
import { completeGoogleSignup, linkGoogleAccount } from './google';

export const server = {
  createEvent,
  updateEvent,
  getChapters,
  getVenues,
  getEventLive,
  createPost,
  updatePost,
  createBook,
  updateBook,
  createTopic,
  updateTopic,
  deleteTopic,
  approveTopic,
  rejectTopic,
  createMember,
  signup,
  changePassword,
  requestPasswordReset,
  resetPassword,
  updateUsername,
  joinChapter,
  leaveChapter,
  getChapterMembership,
  setChapterEmails,
  getEventRsvps,
  setEventRsvp,
  uploadAvatar,
  deleteAccount,
  resendVerification,
  requestEmailChange,
  requestAccountDeletion,
  confirmAccountDeletion,
  completeGoogleSignup,
  linkGoogleAccount,
};
