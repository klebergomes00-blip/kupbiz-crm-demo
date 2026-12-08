import type { CompanyInput } from "./schemas";
export type Company = CompanyInput & {
  id: string;
  organization_id: string;
  created_at: string;
  updated_at: string;
  row_version: number;
  archived_at: string | null;
};
export type Contact = {
  id: string;
  full_name: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  notes: string | null;
  row_version: number;
  archived_at: string | null;
};
export type Assignee = {
  user_id: string;
  full_name: string;
  role: string;
  active: boolean;
};
export type Interaction = {
  id: string;
  kind: string;
  summary: string;
  occurred_at: string;
  created_by: string;
  contact_id: string | null;
};
export type Activity = {
  id: string;
  title: string;
  description: string | null;
  due_at: string | null;
  completed_at: string | null;
  assigned_to: string | null;
  row_version: number;
};
export type Duplicate = { id: string; name: string };
export type LeadState = {
  message: string;
  success?: boolean;
  fields?: Record<string, string[]>;
  duplicates?: Duplicate[];
};
