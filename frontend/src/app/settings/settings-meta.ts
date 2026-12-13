import type { UserSettings } from "@/lib/settings";

export type SettingKey = keyof UserSettings;

export interface SettingDef {
  key: SettingKey;
  title: string;
  description: string;
  control:
    | { kind: "toggle" }
    | { kind: "select"; options: { value: string; label: string }[] }
    | { kind: "radio"; options: { value: string; label: string }[] }
    | { kind: "emoji-set" }
    | { kind: "duration" };
}

export interface SectionDef {
  id: string;
  title: string;
  settings: SettingDef[];
}

export interface TabDef {
  id: string;
  label: string;
  intro?: string;
  sections: SectionDef[];
}

const toggle = { kind: "toggle" } as const;

export const TABS: TabDef[] = [
  {
    id: "ai",
    label: "AI",
    intro: "AI features run on your meeting transcript in this clone. Nothing leaves the meeting without the host's settings allowing it.",
    sections: [
      {
        id: "ai-meeting",
        title: "Meeting summary",
        settings: [
          { key: "ai_summary_default", title: "Meeting summary with AI", description: "Allow an AI summary to be generated from the meeting transcript in meetings you host.", control: toggle },
          { key: "ai_summary_auto_start", title: "Auto-start when meeting starts", description: "Open the AI summary panel automatically once captions start arriving.", control: toggle },
          {
            key: "ai_summary_share",
            title: "Automatically share summary with",
            description: "Who can view the AI summary in meetings you host.",
            control: {
              kind: "radio",
              options: [
                { value: "host_only", label: "Only me (meeting host)" },
                { value: "hosts", label: "Only meeting host and co-hosts" },
                { value: "everyone", label: "All meeting participants" },
              ],
            },
          },
          { key: "ai_participants_can_request", title: "Participants can request AI to start", description: "Participants get a button to ask the host to start the AI summary.", control: toggle },
          { key: "catch_up_prompt", title: "Catch up with AI when joining late", description: "When you join a meeting that is already running, get a prompt to open the AI summary of what has been discussed.", control: toggle },
        ],
      },
      {
        id: "ai-questions",
        title: "AI questions",
        settings: [
          { key: "ai_questions_default", title: "AI questions", description: "Allow questions to be answered from the meeting transcript in meetings you host.", control: toggle },
          {
            key: "ai_questions_who",
            title: "Who can ask questions",
            description: "Who may use AI questions in meetings you host.",
            control: {
              kind: "radio",
              options: [
                { value: "everyone", label: "All participants" },
                { value: "host_only", label: "Only the host" },
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: "general",
    label: "General",
    sections: [
      {
        id: "security",
        title: "Security",
        settings: [
          { key: "cohost_manage_features", title: "Allow co-hosts to manage meeting features", description: "Co-hosts can change participant permissions (rename, share, whiteboard) in meetings you host.", control: toggle },
          { key: "blur_when_hidden", title: "Blur meeting when the tab is hidden", description: "Hide the meeting stage when you switch away from the tab, so meeting content is not visible in previews.", control: toggle },
        ],
      },
      {
        id: "shortcuts",
        title: "Keyboard shortcuts",
        settings: [],
      },
      {
        id: "data",
        title: "Data & Storage",
        settings: [],
      },
    ],
  },
  {
    id: "meeting",
    label: "Meeting",
    sections: [
      {
        id: "general",
        title: "General",
        settings: [
          { key: "host_video_default", title: "Host video", description: "Start your video when you start a meeting.", control: toggle },
          { key: "participant_video_default", title: "Participants video", description: "Start participants' video when they join your meetings.", control: toggle },
          { key: "use_pmi_instant", title: "Use Personal Meeting ID for instant meetings", description: "Instant meetings you start use your Personal Meeting ID instead of a new ID each time.", control: toggle },
        ],
      },
      {
        id: "security",
        title: "Security",
        settings: [
          { key: "waiting_room_default", title: "Waiting Room", description: "Participants wait until you admit them. Applies to meetings you create.", control: toggle },
          { key: "passcode_default", title: "Meeting Passcode", description: "Require a passcode to join meetings you create. The invite link carries it, so link joiners are not asked.", control: toggle },
          { key: "embed_passcode_in_link", title: "Embed passcode in invite link for one-click join", description: "When off, invite links do not carry the passcode and joiners must type it.", control: toggle },
          { key: "authenticated_only_join", title: "Only authenticated users can join", description: "Guests joining from an invite link without an account are refused.", control: toggle },
          { key: "allow_removed_rejoin", title: "Allow removed participants to rejoin", description: "A participant you remove can rejoin the same meeting. When off, removal is permanent for that meeting and the passcode rotates.", control: toggle },
        ],
      },
      {
        id: "schedule",
        title: "Schedule Meeting",
        settings: [
          { key: "join_before_host_default", title: "Allow participants to join before host", description: "Participants can enter the meeting before you start it.", control: toggle },
          { key: "mute_on_entry_default", title: "Mute participants upon entry", description: "Participants join muted in meetings you create.", control: toggle },
          { key: "use_pmi_schedule", title: "Use Personal Meeting ID when scheduling", description: "Scheduled meetings use your Personal Meeting ID. Only one PMI meeting can be scheduled at a time.", control: toggle },
          { key: "chat_default", title: "Chat", description: "Allow participants to send chat messages in meetings you create.", control: toggle },
        ],
      },
      {
        id: "basic",
        title: "In Meeting (Basic)",
        settings: [
          {
            key: "chat_with",
            title: "Chat with",
            description: "Who participant chat messages go to in meetings you host.",
            control: {
              kind: "radio",
              options: [
                { value: "everyone", label: "Everyone" },
                { value: "host_only", label: "Host only" },
              ],
            },
          },
          { key: "auto_save_chat", title: "Auto-saving chats", description: "Save chat messages so they can be read after the meeting. When off, chat exists only while the meeting runs.", control: toggle },
          { key: "enter_to_send", title: "Press Enter to send chat", description: "When off, Enter adds a new line and Ctrl+Enter sends.", control: toggle },
          {
            key: "screen_share_who",
            title: "Screen sharing — who can share",
            description: "Who may start sharing their screen in meetings you host.",
            control: {
              kind: "radio",
              options: [
                { value: "host_only", label: "Host only" },
                { value: "all", label: "All participants" },
              ],
            },
          },
          {
            key: "screen_share_takeover",
            title: "Who can start sharing when someone else is sharing",
            description: "Whether a participant can take over an active share, or only the host can.",
            control: {
              kind: "radio",
              options: [
                { value: "host_only", label: "Host only" },
                { value: "all", label: "All participants" },
              ],
            },
          },
          { key: "reactions_enabled", title: "Meeting reactions", description: "Allow participants to send emoji reactions and non-verbal feedback.", control: toggle },
          { key: "reactions_emoji_set", title: "Reaction emojis", description: "Use the full emoji set, or only the emojis you select.", control: { kind: "emoji-set" } },
          { key: "rename_self_default", title: "Allow participants to rename themselves", description: "Participants can change their display name in meetings you host.", control: toggle },
          { key: "rename_participants", title: "Allow host and co-hosts to rename participants", description: "Host and co-hosts can rename participants from the participants panel.", control: toggle },
        ],
      },
      {
        id: "advanced",
        title: "In Meeting (Advanced)",
        settings: [
          { key: "breakout_enabled", title: "Breakout Room", description: "Allow the host to split the meeting into breakout rooms.", control: toggle },
          { key: "breakout_auto_move_default", title: "Automatically move participants to breakout rooms", description: "Default for new breakout sessions: assigned participants move immediately instead of receiving an invitation.", control: toggle },
          { key: "breakout_allow_return_default", title: "Allow participants to return to the main session", description: "Default for new breakout sessions.", control: toggle },
          { key: "breakout_allow_choose_default", title: "Allow participants to choose room", description: "Default for new breakout sessions: participants may join any open room.", control: toggle },
          { key: "notes_transcription_allowed", title: "Allow participants to keep a transcript in My Notes", description: "Participants' notes keep the captions transcript. When off, their notes save without a transcript.", control: toggle },
        ],
      },
      {
        id: "notifications",
        title: "Notifications",
        settings: [
          { key: "hand_chime", title: "Play a sound when a hand is raised", description: "Hosts hear a chime when a participant raises their hand.", control: toggle },
          { key: "waiting_chime", title: "Play a sound when someone enters the waiting room", description: "Hosts hear a chime when a participant is waiting to be admitted.", control: toggle },
          { key: "join_leave_sounds", title: "Play join and leave sounds", description: "A soft sound plays when participants join or leave.", control: toggle },
        ],
      },
      {
        id: "other",
        title: "Other",
        settings: [
          { key: "feedback_survey", title: "End-of-meeting feedback survey", description: "Ask participants for feedback when they leave meetings you host.", control: toggle },
          { key: "inactivity_opt_out", title: "Do not automatically end meetings after inactivity", description: "Your meetings are not ended for inactivity or for one remaining participant. The 30-hour maximum still applies.", control: toggle },
        ],
      },
    ],
  },
  {
    id: "scheduler",
    label: "Scheduler",
    sections: [
      {
        id: "scheduler-defaults",
        title: "Scheduling defaults",
        settings: [
          { key: "scheduler_default_duration", title: "Default meeting duration", description: "Duration preselected when you schedule a meeting.", control: { kind: "duration" } },
        ],
      },
    ],
  },
  {
    id: "whiteboard",
    label: "Whiteboard",
    sections: [
      {
        id: "whiteboard-sharing",
        title: "Whiteboard sharing",
        settings: [
          { key: "whiteboard_share_default", title: "Allow participants to share a whiteboard", description: "Participants can open a whiteboard for everyone in meetings you host. When off, only the host and co-hosts can.", control: toggle },
          { key: "whiteboard_draw_default", title: "Allow participants to draw", description: "Participants can draw on a shared whiteboard by default.", control: toggle },
          { key: "whiteboard_auto_open", title: "Automatically open shared whiteboards for me", description: "When someone shares a whiteboard, it opens on your screen. When off, you get a prompt instead.", control: toggle },
        ],
      },
    ],
  },
  {
    id: "notes",
    label: "My Notes",
    sections: [
      {
        id: "notes-settings",
        title: "My Notes",
        settings: [
          { key: "notes_transcribe", title: "Transcribe my meetings", description: "Captions are collected into My Notes as a transcript in meetings you host, and your notes keep transcripts by default.", control: toggle },
          { key: "notes_ai_content", title: "AI-generated content in notes", description: "Allow AI summary content to be added to your notes from the AI panel.", control: toggle },
        ],
      },
    ],
  },
  {
    id: "audio-video",
    label: "Audio & Video",
    sections: [
      {
        id: "devices",
        title: "Devices",
        settings: [],
      },
      {
        id: "join-preferences",
        title: "Join preferences",
        settings: [
          { key: "join_muted", title: "Mute my microphone when joining", description: "You join meetings with your microphone off.", control: toggle },
          { key: "join_video_off", title: "Turn off my video when joining", description: "You join meetings with your camera off.", control: toggle },
          { key: "mirror_video", title: "Mirror my video", description: "Your own video preview is mirrored, like looking in a mirror. Others always see the unmirrored image.", control: toggle },
        ],
      },
      {
        id: "in-meeting-display",
        title: "In-meeting display",
        settings: [
          {
            key: "reactions_display",
            title: "Reactions display",
            description: "How floating reactions appear over the meeting stage.",
            control: {
              kind: "select",
              options: [
                { value: "full", label: "Full" },
                { value: "compact", label: "Compact" },
                { value: "hidden", label: "Hidden" },
              ],
            },
          },
          { key: "captions_default", title: "Captions on by default", description: "Live captions start when you join a meeting.", control: toggle },
          { key: "hide_non_video_default", title: "Hide non-video participants by default", description: "Participants without video are hidden from your gallery (you still hear them).", control: toggle },
          { key: "auto_lower_hand", title: "Lower my hand after speaking", description: "Your raised hand lowers automatically after you speak, with a chance to keep it raised.", control: toggle },
          { key: "data_saver", title: "Data Saver", description: "Cap video quality and receive only the active speaker's video. Helpful on slow or metered connections.", control: toggle },
        ],
      },
    ],
  },
];
