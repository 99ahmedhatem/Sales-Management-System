import { useEffect, useState } from "react"
import { supabase } from "../../supabaseClient"
import { useI18n } from "../../i18n/I18nProvider"
import { Button, Modal } from "../ui"
import { toast } from "./toast"

const input =
  "mt-1 w-full rounded border border-[#2a2a2a] bg-[#1a1a1a] px-3 py-2 text-sm text-white focus:border-[#dfff03]/60 focus:outline-none"

interface Props {
  /** The client to request a meeting for; null = closed. */
  lead: { id: string; name: string; notes?: string | null } | null
  onClose: () => void
  onSent?: (request: { id: string; leadId: string; preferredDate: string }) => void
}

/**
 * "Needs meeting" without choosing a sales: request_meeting(…, target_sales_id = null)
 * creates a `new` request that goes to the requester's manager (a manager's request goes to the admin),
 * who then gives it to a sales of their team (assign_meeting_request).
 */
export default function RequestMeetingModal({ lead, onClose, onSent }: Props) {
  const { t } = useI18n()
  const [date, setDate] = useState("")
  const [notes, setNotes] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    setDate("")
    setNotes(lead?.notes ?? "")
    setError("")
    setSending(false)
  }, [lead?.id, lead?.notes])

  async function send() {
    if (!lead || sending) return
    const preferred = date ? new Date(date) : null
    if (!preferred || Number.isNaN(preferred.getTime())) {
      setError("Choose the meeting date and time.")
      return
    }
    if (preferred.getTime() <= Date.now()) {
      setError("Preferred meeting time must be in the future.")
      return
    }
    setSending(true)
    setError("")
    const { data: requestId, error: rpcError } = await supabase.rpc("request_meeting", {
      target_lead_id: lead.id,
      target_sales_id: null,
      request_notes: notes.trim() || null,
      preferred_meeting_date: preferred.toISOString(),
    })
    setSending(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    toast(t("Request sent to your manager to assign a sales"))
    onSent?.({ id: requestId as string, leadId: lead.id, preferredDate: preferred.toISOString() })
    onClose()
  }

  return (
    <Modal
      open={!!lead}
      onClose={() => { if (!sending) onClose() }}
      title={t("Request Meeting — {name}", { name: lead?.name ?? "" })}
    >
      {lead && (
        <div className="space-y-4">
          <p className="text-sm text-[#a0a0a0]">
            {t("The request goes to your manager, who assigns it to a sales from their team.")}
          </p>
          {error && (
            <div role="alert" className="rounded border border-[#ff6464]/30 bg-[#ff6464]/10 p-3 text-sm text-[#ff8888] anim-shake">
              {t(error)}
            </div>
          )}
          <label className="block text-xs text-[#a0a0a0]">
            {t("Meeting date and time")} <span className="text-[#ff8888]">*</span>
            <input
              type="datetime-local"
              required
              value={date}
              min={new Date(Date.now() + 60_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)}
              onChange={(event) => { setDate(event.target.value); setError("") }}
              className={input}
            />
          </label>
          <label className="block text-xs text-[#a0a0a0]">
            {t("Notes (optional)")}
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              dir="auto"
              className={`${input} resize-none`}
            />
          </label>
          <div className="flex gap-2">
            <Button variant="primary" disabled={sending || !date} onClick={() => void send()}>
              {sending ? t("Sending...") : t("Request Meeting")}
            </Button>
            <Button variant="ghost" disabled={sending} onClick={onClose}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
