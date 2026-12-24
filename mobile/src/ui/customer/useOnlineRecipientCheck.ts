import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { initialLearnerId } from "@shared/tutoring/studentLearnerFlow";

/**
 * An online lesson opens on the person chosen in search or in the booking being repeated.
 * Once the family list has loaded, someone who is no longer in it becomes the account holder.
 * Checked once, so a child added on this page is not reset while the list refreshes.
 */
export function useOnlineRecipientCheck(
  online: boolean,
  members: { data?: { id: string }[]; isSuccess: boolean; isFetching: boolean },
  setRecipient: Dispatch<SetStateAction<string>>,
) {
  const checked = useRef(false);
  const { data, isSuccess, isFetching } = members;
  useEffect(() => {
    if (!online || checked.current || !isSuccess || isFetching) return;
    checked.current = true;
    setRecipient((current) => initialLearnerId(data ?? [], current));
  }, [online, data, isSuccess, isFetching, setRecipient]);
}
