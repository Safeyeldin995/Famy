export type AccountDeletionCheck = {
  ok: boolean;
  wallet_forfeit_amount?: number;
  reason?:
    | "active_bookings"
    | "under_review"
    | "unpaid_balance"
    | "funds_owed_to_user"
    | "admin"
    | "not_authenticated";
};

export type StoragePathRef = { bucket: string; path: string };
