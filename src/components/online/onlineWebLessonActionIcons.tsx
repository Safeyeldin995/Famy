import { CalendarClock, MessageCircle, AlertTriangle, XCircle } from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";

export const onlineWebLessonActionIcons = {
  reschedule: <CalendarClock className="h-5 w-5" strokeWidth={ICON_STROKE} />,
  chat: <MessageCircle className="h-5 w-5" strokeWidth={ICON_STROKE} />,
  report: <AlertTriangle className="h-5 w-5" strokeWidth={ICON_STROKE} />,
  cancel: <XCircle className="h-5 w-5" strokeWidth={ICON_STROKE} />,
};