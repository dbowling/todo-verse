/**
 * This file was @generated using pocketbase-typegen (see mise.toml's typegen task).
 * Regenerate with the mise 'typegen' task — never hand-edit. Source of truth: backend/migrations/.
 */

export const Collections = {
  Authorigins: '_authOrigins',
  Externalauths: '_externalAuths',
  Mfas: '_mfas',
  Otps: '_otps',
  Superusers: '_superusers',
  FeatureFlags: 'feature_flags',
  Projects: 'projects',
  Tags: 'tags',
  Tasks: 'tasks',
  UserFeatureFlags: 'user_feature_flags',
  UserSettings: 'user_settings',
  Users: 'users'
} as const;
export type Collections = (typeof Collections)[keyof typeof Collections];

// Alias types for improved usability
export type IsoDateString = string;
export type IsoAutoDateString = string & { readonly autodate: unique symbol };
export type RecordIdString = string;
export type FileNameString = string & { readonly filename: unique symbol };
export type HTMLString = string;

type ExpandType<T> = unknown extends T
  ? T extends unknown
    ? { expand?: unknown }
    : { expand: T }
  : { expand: T };

// System fields
export type BaseSystemFields<T = unknown> = {
  id: RecordIdString;
  collectionId: string;
  collectionName: Collections;
} & ExpandType<T>;

export type AuthSystemFields<T = unknown> = {
  email: string;
  emailVisibility: boolean;
  username: string;
  verified: boolean;
} & BaseSystemFields<T>;

// Record types for each collection

export type AuthoriginsRecord = {
  collectionRef: string;
  created: IsoAutoDateString;
  fingerprint: string;
  id: string;
  recordRef: string;
  updated: IsoAutoDateString;
};

export type ExternalauthsRecord = {
  collectionRef: string;
  created: IsoAutoDateString;
  id: string;
  provider: string;
  providerId: string;
  recordRef: string;
  updated: IsoAutoDateString;
};

export type MfasRecord = {
  collectionRef: string;
  created: IsoAutoDateString;
  id: string;
  method: string;
  recordRef: string;
  updated: IsoAutoDateString;
};

export type OtpsRecord = {
  collectionRef: string;
  created: IsoAutoDateString;
  id: string;
  password: string;
  recordRef: string;
  sentTo?: string;
  updated: IsoAutoDateString;
};

export type SuperusersRecord = {
  created: IsoAutoDateString;
  email: string;
  emailVisibility?: boolean;
  id: string;
  password: string;
  tokenKey: string;
  updated: IsoAutoDateString;
  verified?: boolean;
};

export type FeatureFlagsRecord = {
  created: IsoAutoDateString;
  description?: string;
  details?: string;
  enabled?: boolean;
  id: string;
  key: string;
  title?: string;
  updated: IsoAutoDateString;
  userOptIn?: boolean;
};

export const ProjectsStatusOptions = {
  new: 'new',
  completed: 'completed',
  canceled: 'canceled'
} as const;
export type ProjectsStatusOptions =
  (typeof ProjectsStatusOptions)[keyof typeof ProjectsStatusOptions];

export const ProjectsWhenOptions = {
  today: 'today',
  upcoming: 'upcoming',
  anytime: 'anytime',
  someday: 'someday'
} as const;
export type ProjectsWhenOptions = (typeof ProjectsWhenOptions)[keyof typeof ProjectsWhenOptions];

export const ProjectsImportanceOptions = {
  notImportant: 'notImportant',
  important: 'important',
  committed: 'committed'
} as const;
export type ProjectsImportanceOptions =
  (typeof ProjectsImportanceOptions)[keyof typeof ProjectsImportanceOptions];
export type ProjectsRecord<TareaOrder = unknown> = {
  areaOrder?: null | TareaOrder;
  created: IsoAutoDateString;
  deadline?: IsoDateString;
  deletedAt?: IsoDateString;
  id: string;
  importance?: ProjectsImportanceOptions;
  isDeleted?: boolean;
  name?: string;
  notes?: string;
  order: string;
  processedAt?: IsoDateString;
  purgedAt?: IsoDateString;
  status: ProjectsStatusOptions;
  tags?: RecordIdString[];
  upcomingAt?: IsoDateString;
  updated: IsoAutoDateString;
  user: RecordIdString;
  when: ProjectsWhenOptions;
};

export type TagsRecord = {
  areaOrder?: string;
  created: IsoAutoDateString;
  deletedAt?: IsoDateString;
  id: string;
  isArea?: boolean;
  name: string;
  updated: IsoAutoDateString;
  user: RecordIdString;
};

export const TasksStatusOptions = {
  new: 'new',
  completed: 'completed',
  canceled: 'canceled'
} as const;
export type TasksStatusOptions = (typeof TasksStatusOptions)[keyof typeof TasksStatusOptions];

export const TasksWhenOptions = {
  today: 'today',
  upcoming: 'upcoming',
  anytime: 'anytime',
  someday: 'someday'
} as const;
export type TasksWhenOptions = (typeof TasksWhenOptions)[keyof typeof TasksWhenOptions];

export const TasksImportanceOptions = {
  notImportant: 'notImportant',
  important: 'important',
  committed: 'committed'
} as const;
export type TasksImportanceOptions =
  (typeof TasksImportanceOptions)[keyof typeof TasksImportanceOptions];
export type TasksRecord<Tsubtasks = unknown> = {
  created: IsoAutoDateString;
  deadline?: IsoDateString;
  deletedAt?: IsoDateString;
  id: string;
  importance?: TasksImportanceOptions;
  isDeleted?: boolean;
  isInbox?: boolean;
  name?: string;
  notes?: string;
  order: string;
  processedAt?: IsoDateString;
  project?: RecordIdString;
  purgedAt?: IsoDateString;
  status: TasksStatusOptions;
  subtasks?: null | Tsubtasks;
  tags?: RecordIdString[];
  upcomingAt?: IsoDateString;
  updated: IsoAutoDateString;
  user: RecordIdString;
  when: TasksWhenOptions;
};

export type UserFeatureFlagsRecord = {
  created: IsoAutoDateString;
  enabled?: boolean;
  flag: RecordIdString;
  id: string;
  updated: IsoAutoDateString;
  user: RecordIdString;
};

export const UserSettingsWeekStartsOnOptions = {
  sunday: 'sunday',
  monday: 'monday',
  tuesday: 'tuesday',
  wednesday: 'wednesday',
  thursday: 'thursday',
  friday: 'friday',
  saturday: 'saturday'
} as const;
export type UserSettingsWeekStartsOnOptions =
  (typeof UserSettingsWeekStartsOnOptions)[keyof typeof UserSettingsWeekStartsOnOptions];

export const UserSettingsUrgencyWindowOptions = {
  today: 'today',
  '2days': '2days',
  '3days': '3days',
  '7days': '7days'
} as const;
export type UserSettingsUrgencyWindowOptions =
  (typeof UserSettingsUrgencyWindowOptions)[keyof typeof UserSettingsUrgencyWindowOptions];
export type UserSettingsRecord = {
  created: IsoAutoDateString;
  id: string;
  updated: IsoAutoDateString;
  urgencyWindow?: UserSettingsUrgencyWindowOptions;
  user: RecordIdString;
  weekStartsOn?: UserSettingsWeekStartsOnOptions;
};

export type UsersRecord = {
  avatar?: FileNameString;
  created: IsoAutoDateString;
  email: string;
  emailVisibility?: boolean;
  id: string;
  name?: string;
  password: string;
  tokenKey: string;
  updated: IsoAutoDateString;
  verified?: boolean;
};

// Response types include system fields and match responses from the PocketBase API
export type AuthoriginsResponse<Texpand = unknown> = Required<AuthoriginsRecord> &
  BaseSystemFields<Texpand>;
export type ExternalauthsResponse<Texpand = unknown> = Required<ExternalauthsRecord> &
  BaseSystemFields<Texpand>;
export type MfasResponse<Texpand = unknown> = Required<MfasRecord> & BaseSystemFields<Texpand>;
export type OtpsResponse<Texpand = unknown> = Required<OtpsRecord> & BaseSystemFields<Texpand>;
export type SuperusersResponse<Texpand = unknown> = Required<SuperusersRecord> &
  AuthSystemFields<Texpand>;
export type FeatureFlagsResponse<Texpand = unknown> = Required<FeatureFlagsRecord> &
  BaseSystemFields<Texpand>;
export type ProjectsResponse<TareaOrder = unknown, Texpand = unknown> = Required<
  ProjectsRecord<TareaOrder>
> &
  BaseSystemFields<Texpand>;
export type TagsResponse<Texpand = unknown> = Required<TagsRecord> & BaseSystemFields<Texpand>;
export type TasksResponse<Tsubtasks = unknown, Texpand = unknown> = Required<
  TasksRecord<Tsubtasks>
> &
  BaseSystemFields<Texpand>;
export type UserFeatureFlagsResponse<Texpand = unknown> = Required<UserFeatureFlagsRecord> &
  BaseSystemFields<Texpand>;
export type UserSettingsResponse<Texpand = unknown> = Required<UserSettingsRecord> &
  BaseSystemFields<Texpand>;
export type UsersResponse<Texpand = unknown> = Required<UsersRecord> & AuthSystemFields<Texpand>;

// Types containing all Records and Responses, useful for creating typing helper functions

export type CollectionRecords = {
  _authOrigins: AuthoriginsRecord;
  _externalAuths: ExternalauthsRecord;
  _mfas: MfasRecord;
  _otps: OtpsRecord;
  _superusers: SuperusersRecord;
  feature_flags: FeatureFlagsRecord;
  projects: ProjectsRecord;
  tags: TagsRecord;
  tasks: TasksRecord;
  user_feature_flags: UserFeatureFlagsRecord;
  user_settings: UserSettingsRecord;
  users: UsersRecord;
};

export type CollectionResponses = {
  _authOrigins: AuthoriginsResponse;
  _externalAuths: ExternalauthsResponse;
  _mfas: MfasResponse;
  _otps: OtpsResponse;
  _superusers: SuperusersResponse;
  feature_flags: FeatureFlagsResponse;
  projects: ProjectsResponse;
  tags: TagsResponse;
  tasks: TasksResponse;
  user_feature_flags: UserFeatureFlagsResponse;
  user_settings: UserSettingsResponse;
  users: UsersResponse;
};

// Utility types for create/update operations

type ProcessCreateAndUpdateFields<T> = Omit<
  {
    // Omit AutoDate fields
    [
      K in keyof T as Extract<T[K], IsoAutoDateString> extends never ? K : never // Convert FileNameString to File
    ]: T[K] extends infer U
      ? U extends FileNameString | FileNameString[]
        ? U extends any[]
          ? File[]
          : File
        : U
      : never;
  },
  'id'
>;

// Create type for Auth collections
export type CreateAuth<T> = {
  id?: RecordIdString;
  email: string;
  emailVisibility?: boolean;
  password: string;
  passwordConfirm: string;
  verified?: boolean;
} & ProcessCreateAndUpdateFields<T>;

// Create type for Base collections
export type CreateBase<T> = {
  id?: RecordIdString;
} & ProcessCreateAndUpdateFields<T>;

// Update type for Auth collections
export type UpdateAuth<T> = Partial<
  Omit<ProcessCreateAndUpdateFields<T>, keyof AuthSystemFields>
> & {
  email?: string;
  emailVisibility?: boolean;
  oldPassword?: string;
  password?: string;
  passwordConfirm?: string;
  verified?: boolean;
};

// Update type for Base collections
export type UpdateBase<T> = Partial<Omit<ProcessCreateAndUpdateFields<T>, keyof BaseSystemFields>>;

// Get the correct create type for any collection
export type Create<T extends keyof CollectionResponses> =
  CollectionResponses[T] extends AuthSystemFields
    ? CreateAuth<CollectionRecords[T]>
    : CreateBase<CollectionRecords[T]>;

// Get the correct update type for any collection
export type Update<T extends keyof CollectionResponses> =
  CollectionResponses[T] extends AuthSystemFields
    ? UpdateAuth<CollectionRecords[T]>
    : UpdateBase<CollectionRecords[T]>;
