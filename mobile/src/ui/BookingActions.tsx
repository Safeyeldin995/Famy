import { useEffect, useState } from "react";
import { reviewErrorKey } from "@shared/chat/abuseFilter";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { useSession } from "@/lib/session";
import { useBookingPayment } from "@/lib/queries";
import { moneyHeld } from "@shared/payments/refundOwed";
import {
  useBookingReview,
  useSubmitReview,
  useCancelBooking,
  useCancellationReasons,
  useUpdateBookingStatus,
  useBookingExpirySettings,
  useBookingCancellationFee,
} from "@/lib/bookingQueries";
import { autoCompleteClosesAt } from "@shared/booking/completion-auto";
import { dateTime, money } from "@/lib/presentation";
import { Button } from "./Button";
import { Text } from "./Text";
import { Choices, Field, QueryState, ui } from "./Page";
import { space } from "./theme";
import { StarRatingInput } from "./StarRatingInput";
import { BookingProblem } from "./BookingProblem";
import { useToast } from "./Toast";
import { customerRebookParams, shouldShowCustomerRebook } from "@shared/booking/customerRebook";
import { hapticSuccess } from "./haptics";
import { cancelBlockReason, cancelFeeState } from "@shared/booking/cancelConfirm";
import { rpcErrorKey } from "@shared/rpcErrorMessage";
export function BookingActions({
  booking,
  suppressRebook = false,
  initialRating = 0,
  layout = "card",
  cancelAsText = false,
  onlineModificationClosed = false,
}: {
  booking: {
    id: string;
    provider_id: string;
    customer_id: string;
    status: string;
    start_at?: string;
    completion_requested_at?: string | null;
    service_mode?: string | null;
  };
  suppressRebook?: boolean;
  initialRating?: number;
  layout?: "card" | "plain";
  /** Show cancel as red text (booking detail footer). */
  cancelAsText?: boolean;
  onlineModificationClosed?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { session } = useSession();
  const expirySettings = useBookingExpirySettings();
  const cancel = useCancelBooking();
  const updateStatus = useUpdateBookingStatus();
  const reasons = useCancellationReasons();
  const review = useBookingReview(booking.status === "completed" ? booking.id : undefined);
  const submit = useSubmitReview();
  const [open, setOpen] = useState(false);
  const [confirmArrivalOpen, setConfirmArrivalOpen] = useState(false);
  const [confirmCompletionOpen, setConfirmCompletionOpen] = useState(false);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [rating, setRating] = useState(initialRating);
  const [comment, setComment] = useState("");
  useEffect(() => {
    if (initialRating > 0) setRating(initialRating);
  }, [initialRating]);
  const [error, setError] = useState("");
  const cancelFee = useBookingCancellationFee(booking.id, open);
  const cancelPayment = useBookingPayment(open ? booking.id : undefined);
  const [cancelError, setCancelError] = useState("");
  useEffect(() => {
    if (onlineModificationClosed) setOpen(false);
  }, [onlineModificationClosed]);
  // The fee is only deducted from money already paid (card or InstaPay receipt).
  const feeApplies =
    (cancelFee.data ?? 0) > 0 &&
    !!cancelPayment.data &&
    moneyHeld({
      paymentStatus: cancelPayment.data.status,
      methodType: cancelPayment.data.payment_method_type,
      proofPath: cancelPayment.data.proof_path,
    });
  if (booking.customer_id !== session?.user.id) return null;
  const available = (reasons.data ?? []).filter((r) =>
    r.applicable_statuses.includes(booking.status),
  );
  const selected = available.find((r) => r.id === reasonId);
  const feeState = cancelFeeState({
    status: booking.status,
    feeLoading: cancelFee.isLoading || cancelPayment.isLoading,
    feeError: cancelFee.isError || cancelPayment.isError,
    feeLoaded: cancelFee.isSuccess && cancelPayment.isSuccess,
  });
  const cancelBlock = cancelBlockReason({
    feeState,
    reasonSelected: !!selected,
    requiresNote: !!selected?.requires_note,
    note,
  });
  const feeAmount = money(cancelFee.data ?? 0, i18n.language);
  // After the provider set off, cancelling is still possible but has a fee.
  const lateStage = booking.status === "on_the_way" || booking.status === "arrived";
  const cancellable =
    (booking.status === "pending" || booking.status === "confirmed" || lateStage) &&
    !(booking.service_mode === "online" && onlineModificationClosed);
  const onlineCancelClosed =
    booking.service_mode === "online" &&
    onlineModificationClosed &&
    (booking.status === "pending" || booking.status === "confirmed" || lateStage);
  const shell = layout === "card" ? ui.card : { gap: space.md } as const;
  return (
    <View style={shell}>
      {error && <Text tone="danger">{error}</Text>}
      {onlineCancelClosed ? (
        <Text tone="muted">{t("common.rpcErrors.onlineLessonModificationClosed")}</Text>
      ) : null}
      {booking.status === "arrived" && (
        <>
          <Text weight="bold">{t("bookingDetail.waitingArrivalConfirmTitle")}</Text>
          <Text tone="muted">{t("bookingDetail.waitingArrivalConfirmBody")}</Text>
          {confirmArrivalOpen ? (
            <>
              <Text>{t("bookingDetail.confirmArrivalBody")}</Text>
              <Button
                label={t("bookingDetail.confirmArrival")}
                loading={updateStatus.isPending}
                onPress={() =>
                  updateStatus.mutate(
                    { id: booking.id, status: "in_progress" },
                    {
                      onSuccess: () => {
                        setConfirmArrivalOpen(false);
                        toast.show(t("mobile.bookingUpdated"));
                      },
                      onError: () => setError(t("common.somethingWentWrong")),
                    },
                  )
                }
              />
              <Button
                variant="secondary"
                label={t("bookingDetail.keep")}
                disabled={updateStatus.isPending}
                onPress={() => setConfirmArrivalOpen(false)}
              />
            </>
          ) : (
            <Button
              label={t("bookingDetail.confirmArrival")}
              disabled={updateStatus.isPending}
              onPress={() => setConfirmArrivalOpen(true)}
            />
          )}
        </>
      )}
      {booking.status === "completion_requested" && (
        <>
          <Text weight="bold">{t("bookingDetail.completionRequestedTitle")}</Text>
          {booking.completion_requested_at && expirySettings.data ? (
            <Text tone="muted" style={{ textAlign: "center" }}>
              {t("bookingDetail.autoCompleteHint", {
                time: dateTime(
                  autoCompleteClosesAt(
                    booking.completion_requested_at,
                    expirySettings.data,
                  ).toISOString(),
                  i18n.language,
                ),
              })}
            </Text>
          ) : null}
          {confirmCompletionOpen ? (
            <>
              <Button
                label={t("bookingDetail.confirmCompletion")}
                loading={updateStatus.isPending}
                onPress={() =>
                  updateStatus.mutate(
                    { id: booking.id, status: "completed" },
                    {
                      onSuccess: () => {
                        setConfirmCompletionOpen(false);
                        toast.show(t("mobile.bookingUpdated"));
                      },
                      onError: () => setError(t("common.somethingWentWrong")),
                    },
                  )
                }
              />
              <Button
                variant="secondary"
                label={t("bookingDetail.keep")}
                disabled={updateStatus.isPending}
                onPress={() => setConfirmCompletionOpen(false)}
              />
            </>
          ) : (
            <Button
              label={t("bookingDetail.confirmCompletion")}
              disabled={updateStatus.isPending}
              onPress={() => setConfirmCompletionOpen(true)}
            />
          )}
        </>
      )}
      {cancellable && !cancelAsText ? (
        <Button
          variant="secondary"
          label={t(
            booking.status === "pending"
              ? "bookingDetail.cancelRequest"
              : lateStage
                ? "bookingDetail.cancelWithFee"
                : "bookingDetail.cancel",
          )}
          onPress={() => setOpen(true)}
        />
      ) : null}
      {cancellable && cancelAsText && !open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(
            booking.status === "pending"
              ? "bookingDetail.cancelRequest"
              : lateStage
                ? "bookingDetail.cancelWithFee"
                : "bookingDetail.cancel",
          )}
          onPress={() => setOpen(true)}
        >
          <Text tone="danger" weight="bold" style={{ textAlign: "center", paddingVertical: space.md }}>
            {t(
              booking.status === "pending"
                ? "bookingDetail.cancelRequest"
                : lateStage
                  ? "bookingDetail.cancelWithFee"
                  : "bookingDetail.cancel",
            )}
          </Text>
        </Pressable>
      ) : null}
      {open && cancellable && (
        <>
          {feeState === "loading" ? (
            <Text tone="muted">{t("bookingDetail.cancelFeeLoading")}</Text>
          ) : feeState === "error" ? (
            <>
              <Text tone="danger">{t("bookingDetail.cancelFeeLoadFailed")}</Text>
              <Button
                variant="secondary"
                label={t("common.retry")}
                onPress={() => {
                  void cancelFee.refetch();
                  void cancelPayment.refetch();
                }}
              />
            </>
          ) : (
            <Text weight={(cancelFee.data ?? 0) > 0 ? "bold" : undefined}>
              {booking.status === "pending"
                ? t("bookingDetail.cancelRequestFree")
                : feeApplies
                  ? t("bookingDetail.cancelFeeNotice", { amount: feeAmount })
                  : (cancelFee.data ?? 0) > 0
                    ? t("bookingDetail.cancelFeeNoticeUnpaid", { amount: feeAmount })
                    : t("bookingDetail.cancelNoFeeNow")}
            </Text>
          )}
          {feeState === "known" && (booking.status === "pending" || (cancelFee.data ?? 0) <= 0) ? (
            <Text size="sm" tone="muted">
              {t("bookingDetail.cancelIrreversible")}
            </Text>
          ) : null}
          {booking.service_mode === "online" ? (
            <Text size="sm" tone="muted">
              {t("wallet.refundDisclosure")}
            </Text>
          ) : null}
          <QueryState query={reasons} empty={!available.length} />
          <Choices
            label={t("bookingDetail.cancelReasonLabel")}
            value={reasonId}
            onChange={(value) => {
              setReasonId(value);
              setCancelError("");
            }}
            options={available.map((r) => ({
              value: r.id,
              label: i18n.language === "ar" ? r.name_ar : r.name_en,
            }))}
          />
          <Field
            label={t(
              selected?.requires_note
                ? "bookingDetail.cancelNoteRequired"
                : "bookingDetail.cancelNoteOptional",
            )}
            value={note}
            onChangeText={setNote}
            multiline
          />
          {cancelError ? <Text tone="danger">{cancelError}</Text> : null}
          {cancelBlock === "reason" || cancelBlock === "note" ? (
            <Text size="sm" tone="muted">
              {t(
                cancelBlock === "reason"
                  ? "bookingDetail.cancelPickReasonFirst"
                  : "bookingDetail.cancelNoteNeeded",
              )}
            </Text>
          ) : null}
          <Button
            label={
              feeApplies
                ? t("bookingDetail.cancelConfirmWithFee", { amount: feeAmount })
                : t("bookingDetail.cancelConfirm")
            }
            disabled={cancelBlock !== null}
            loading={cancel.isPending}
            onPress={() => {
              setCancelError("");
              cancel.mutate(
                { bookingId: booking.id, reasonId, note },
                {
                  onSuccess: () => {
                    setOpen(false);
                    toast.show(
                      booking.status === "pending"
                        ? t("bookingDetail.cancelRequestDone")
                        : feeApplies
                          ? t("bookingDetail.cancelDoneFee", { amount: feeAmount })
                          : t("bookingDetail.cancelDoneFree"),
                    );
                  },
                  onError: (e) => setCancelError(t(rpcErrorKey(e))),
                },
              );
            }}
          />
          <Button
            variant="secondary"
            label={t("bookingDetail.keepBooking")}
            disabled={cancel.isPending}
            onPress={() => {
              setOpen(false);
              setCancelError("");
            }}
          />
        </>
      )}
      {booking.status === "completed" && (
        <>
          <QueryState query={review} />
          {review.data ? (
            <>
              <StarRatingInput value={review.data.rating} readOnly />
              <Text>{review.data.comment}</Text>
            </>
          ) : (
            !review.isLoading &&
            !review.isError && (
              <>
                <StarRatingInput
                  label={t("mobileBooking.rating")}
                  value={rating}
                  onChange={setRating}
                />
                <Field
                  label={t("mobileBooking.review")}
                  value={comment}
                  onChangeText={setComment}
                  multiline
                />
                <Button
                  label={t("bookingDetail.submitReview")}
                  disabled={rating === 0}
                  loading={submit.isPending}
                  onPress={() =>
                    submit.mutate(
                      {
                        bookingId: booking.id,
                        providerId: booking.provider_id,
                        rating,
                        comment,
                      },
                      {
                        onSuccess: () => {
                          hapticSuccess();
                          toast.show(t("bookingDetail.reviewSubmitted"));
                        },
                        onError: (e) => setError(t(reviewErrorKey(e, "common.somethingWentWrong"))),
                      },
                    )
                  }
                />
              </>
            )
          )}
        </>
      )}
      {booking.service_mode !== "online" && booking.status !== "pending" ? (
        <BookingProblem booking={booking} />
      ) : null}
      {!suppressRebook && shouldShowCustomerRebook(booking.status) ? (
        <Button
          label={t("mobile.bookAgain")}
          onPress={() =>
            router.push({
              pathname: "/book/[providerId]",
              params: customerRebookParams(booking),
            })
          }
        />
      ) : null}
    </View>
  );
}
