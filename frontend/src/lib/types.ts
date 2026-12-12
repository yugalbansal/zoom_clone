export interface User {
  id: number;
  name: string;
  email: string;
  is_demo: boolean;
}

export interface Meeting {
  id: number;
  meeting_code: string;
  formatted_code: string;
  title: string;
  description: string;
  type: "instant" | "scheduled";
  status: "scheduled" | "live" | "ended";
  start_time: string;
  duration_minutes: number;
  host_id: number;
  host_name: string;
  is_host: boolean;
  created_at: string;
}

export interface Participant {
  id: number;
  display_name: string;
  role: "host" | "participant";
  joined_at: string;
}
