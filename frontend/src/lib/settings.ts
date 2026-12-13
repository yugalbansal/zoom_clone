/** User settings shape, mirroring the backend allowlist. */

export interface UserSettings {
  waiting_room_default: boolean;
  passcode_default: boolean;
  embed_passcode_in_link: boolean;
  authenticated_only_join: boolean;
  host_video_default: boolean;
  participant_video_default: boolean;
  join_before_host_default: boolean;
  mute_on_entry_default: boolean;
  use_pmi_instant: boolean;
  use_pmi_schedule: boolean;
  chat_default: boolean;
  chat_with: "everyone" | "host_only";
  auto_save_chat: boolean;
  screen_share_who: "host_only" | "all";
  screen_share_takeover: "host_only" | "all";
  reactions_enabled: boolean;
  reactions_emoji_set: "all" | "selected";
  reactions_selected: string[];
  allow_removed_rejoin: boolean;
  rename_self_default: boolean;
  rename_participants: boolean;
  feedback_survey: boolean;
  join_leave_sounds: boolean;
  breakout_enabled: boolean;
  breakout_auto_move_default: boolean;
  breakout_allow_return_default: boolean;
  breakout_allow_choose_default: boolean;
  notes_transcription_allowed: boolean;
  cohost_manage_features: boolean;
  inactivity_opt_out: boolean;
  whiteboard_share_default: boolean;
  whiteboard_draw_default: boolean;
  whiteboard_auto_open: boolean;
  ai_summary_default: boolean;
  ai_summary_auto_start: boolean;
  ai_summary_share: "host_only" | "hosts" | "everyone";
  ai_questions_default: boolean;
  ai_questions_who: "everyone" | "host_only";
  ai_participants_can_request: boolean;
  notes_ai_content: boolean;
  notes_transcribe: boolean;
  catch_up_prompt: boolean;
  reactions_display: "full" | "compact" | "hidden";
  hand_chime: boolean;
  waiting_chime: boolean;
  captions_default: boolean;
  hide_non_video_default: boolean;
  auto_lower_hand: boolean;
  data_saver: boolean;
  join_muted: boolean;
  join_video_off: boolean;
  mirror_video: boolean;
  enter_to_send: boolean;
  blur_when_hidden: boolean;
  camera_id: string;
  mic_id: string;
  speaker_id: string;
  scheduler_default_duration: number;
}

export const DEFAULT_SETTINGS: UserSettings = {
  waiting_room_default: false,
  passcode_default: true,
  embed_passcode_in_link: true,
  authenticated_only_join: false,
  host_video_default: false,
  participant_video_default: false,
  join_before_host_default: false,
  mute_on_entry_default: false,
  use_pmi_instant: false,
  use_pmi_schedule: false,
  chat_default: true,
  chat_with: "everyone",
  auto_save_chat: false,
  screen_share_who: "all",
  screen_share_takeover: "host_only",
  reactions_enabled: true,
  reactions_emoji_set: "all",
  reactions_selected: ["👏", "👍", "❤️", "😂", "😮", "🎉"],
  allow_removed_rejoin: false,
  rename_self_default: true,
  rename_participants: true,
  feedback_survey: true,
  join_leave_sounds: true,
  breakout_enabled: true,
  breakout_auto_move_default: false,
  breakout_allow_return_default: true,
  breakout_allow_choose_default: false,
  notes_transcription_allowed: true,
  cohost_manage_features: true,
  inactivity_opt_out: false,
  whiteboard_share_default: false,
  whiteboard_draw_default: false,
  whiteboard_auto_open: false,
  ai_summary_default: true,
  ai_summary_auto_start: false,
  ai_summary_share: "everyone",
  ai_questions_default: true,
  ai_questions_who: "everyone",
  ai_participants_can_request: true,
  notes_ai_content: true,
  notes_transcribe: true,
  catch_up_prompt: false,
  reactions_display: "full",
  hand_chime: true,
  waiting_chime: true,
  captions_default: false,
  hide_non_video_default: false,
  auto_lower_hand: true,
  data_saver: false,
  join_muted: false,
  join_video_off: false,
  mirror_video: true,
  enter_to_send: true,
  blur_when_hidden: false,
  camera_id: "",
  mic_id: "",
  speaker_id: "",
  scheduler_default_duration: 30,
};
