import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, AlertCircle, Send, Clock } from "lucide-react";
import { Field, SelectField, Honeypot } from "./FormFields.jsx";
import { useExperiences } from "../lib/experienceContext.jsx";
import { useEnquiry } from "../lib/enquiryContext.jsx";
import { canBook, canEnquire, formatPrice } from "../lib/experienceMerge.js";
import { postFunction, ApiError } from "../lib/api.js";
import { GENERAL_ID, todayISO, validateRequest } from "../lib/validation.js";
import { supabase } from "../lib/supabase.js";
import { categories, categoryById } from "../data/categories.js";
import { useSearchParams } from "../lib/router.jsx";

const initial = {
  name: "",
  email: "",
  phone: "",
  date: "",
  guests: "",
  message: "",
  website: "", // honeypot — must stay empty
  departureId: "",
  specialRequirements: "",
  emergencyName: "",
  emergencyPhone: "",
  emergencyRelation: "",
};

// Server field names -> form field names, for showing server-side errors inline.
const SERVER_FIELD_MAP = {
  name: "name",
  email: "email",
  phone: "phone",
  experienceId: "experience",
  preferredDate: "date",
  departureId: "departureId",
  specialRequirements: "specialRequirements",
  guests: "guests",
  message: "message",
};

export function BookingEnquiry() {
  const experiences = useExperiences();
  const { selectedId, setSelectedId, mode, setMode, requestKey } = useEnquiry();

  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | submitting | success
  const [serverError, setServerError] = useState(null);
  const [result, setResult] = useState(null); // { mode, reference, acknowledged }
  const nameRef = useRef(null);

  // /plan?category=wildlife-safari arrives from a category with nothing listed
  // yet: start a general enquiry with that interest filled in.
  const [params] = useSearchParams();
  const [interest, setInterest] = useState(() => categoryById[params.get("category")]?.id ?? "");
  useEffect(() => {
    if (categoryById[params.get("category")] && !selectedId) setSelectedId(GENERAL_ID);
  }, []);

  const anyBookable = experiences.some(canBook);
  const experience = experiences.find((x) => x.id === selectedId);

  // The experience decides which journey is possible.
  let effectiveMode = mode;
  if (experience) {
    if (!canBook(experience)) effectiveMode = "enquiry";
    else if (!canEnquire(experience)) effectiveMode = "booking";
  } else if (effectiveMode === "booking" && !anyBookable) {
    effectiveMode = "enquiry";
  }
  const isBooking = effectiveMode === "booking";
  const showToggle = anyBookable && (!experience || (canBook(experience) && canEnquire(experience)));

  // When the team has published specific dates for this experience, booking
  // requests are limited to those dates (and the places left on each).
  const [openDates, setOpenDates] = useState([]);
  const expId = experience?.id;
  useEffect(() => {
    setOpenDates([]);
    if (!supabase || !expId || !isBooking) return;
    let cancelled = false;
    Promise.resolve(supabase.rpc("open_dates", { p_experience: expId })).then(({ data, error }) => {
      if (!cancelled && !error && Array.isArray(data)) setOpenDates(data);
    });
    return () => {
      cancelled = true;
    };
  }, [expId, isBooking]);

  // Scheduled departures (set up by the team) take priority over loose dates: a booking
  // is then tied to one departure, and the database checks the places left.
  const [departures, setDepartures] = useState([]);
  useEffect(() => {
    setDepartures([]);
    if (!supabase || !expId || !isBooking) return;
    let cancelled = false;
    Promise.resolve(supabase.rpc("public_departures", { p_experience: expId })).then(({ data, error }) => {
      if (!cancelled && !error && Array.isArray(data)) setDepartures(data);
    });
    return () => {
      cancelled = true;
    };
  }, [expId, isBooking]);
  const hasDepartures = isBooking && departures.length > 0;
  const departureOptions = departures.map((d) => ({
    value: d.id,
    label: `${d.name ? `${d.name}: ` : ""}${new Date(`${d.departure_date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}${d.return_date && d.return_date !== d.departure_date ? ` to ${new Date(`${d.return_date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""} (${d.remaining} place${d.remaining === 1 ? "" : "s"} left)`,
  }));
  const chosenDeparture = departures.find((d) => d.id === values.departureId);
  const dateOptions = openDates.map((d) => ({
    value: d.on_date,
    label: `${new Date(`${d.on_date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}${d.remaining !== null ? ` (${d.remaining} place${d.remaining === 1 ? "" : "s"} left)` : ""}`,
  }));

  const options = useMemo(() => {
    const list = experiences
      .filter((x) => (isBooking ? canBook(x) : canEnquire(x)))
      .map((x) => ({ value: x.id, label: x.title }));
    // Enquiries can be general; booking requests always need a specific experience.
    return isBooking ? list : [...list, { value: GENERAL_ID, label: "Not sure yet: general enquiry" }];
  }, [experiences, isBooking]);

  // When the modal (or any other part of the page) picks an experience, move
  // keyboard focus to the form once the page has scrolled to it.
  useEffect(() => {
    if (requestKey === 0) return;
    const t = setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 150);
    return () => clearTimeout(t);
  }, [requestKey]);

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((p) => {
      const next = { ...p, [name]: value };
      if (name === "departureId") next.date = departures.find((d) => d.id === value)?.departure_date ?? "";
      return next;
    });
    if (errors[name]) setErrors((p) => ({ ...p, [name]: undefined }));
  }

  function handleExperienceChange(e) {
    setSelectedId(e.target.value);
    if (errors.experience) setErrors((p) => ({ ...p, experience: undefined }));
  }

  function chooseMode(next) {
    if (next === effectiveMode) return;
    setMode(next);
    // An experience that can't do the new journey would be a dead end — clear it.
    if (experience && !(next === "booking" ? canBook(experience) : canEnquire(experience))) {
      setSelectedId("");
    }
    setErrors({});
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const found = validateRequest(
      { ...values, experience: selectedId },
      effectiveMode,
      experience,
    );
    if (hasDepartures) {
      delete found.date;
      if (!values.departureId) found.departureId = "Choose one of the departures.";
    }
    setErrors(found);
    if (Object.keys(found).length) {
      // Move focus to the first invalid field so keyboard/screen-reader users land on it.
      const first = Object.keys(found)[0];
      document.getElementById(first)?.focus();
      return;
    }
    setStatus("submitting");
    setServerError(null);

    try {
      const body = await postFunction(isBooking ? "booking-request" : "enquiry", {
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        experienceId: selectedId === GENERAL_ID ? undefined : selectedId,
        interestCategory: !isBooking && interest ? interest : undefined,
        preferredDate: values.date || undefined,
        guests: values.guests || undefined,
        message: values.message || undefined,
        website: values.website,
        ...(hasDepartures
          ? {
              departureId: values.departureId,
              specialRequirements: values.specialRequirements || undefined,
              emergencyName: values.emergencyName || undefined,
              emergencyPhone: values.emergencyPhone || undefined,
              emergencyRelation: values.emergencyRelation || undefined,
            }
          : {}),
      });
      setResult({
        mode: effectiveMode,
        reference: body.reference ?? null,
        acknowledged: body.acknowledged === true,
      });
      setStatus("success");
      setValues(initial);
      setSelectedId("");
      setInterest("");
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const mapped = {};
        for (const [k, msg] of Object.entries(err.fieldErrors)) {
          if (SERVER_FIELD_MAP[k]) mapped[SERVER_FIELD_MAP[k]] = msg;
        }
        setErrors(mapped);
      }
      setServerError(
        err?.message || "Something went wrong sending your request. Please try again.",
      );
      setStatus("idle");
    }
  }

  if (status === "success") {
    const wasBooking = result?.mode === "booking";
    return (
      <section id="enquiry" className="relative bg-sand-200 py-16 sm:py-24">
        <div className="mx-auto max-w-2xl px-5 text-center sm:px-8" role="status">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          >
            <div className="mx-auto inline-flex rounded-2xl bg-gold-400/40 p-5 text-forest-800">
              {wasBooking ? <Clock size={48} /> : <CheckCircle2 size={48} />}
            </div>
            <h2 className="mt-6 font-display text-3xl font-semibold text-forest-800 sm:text-4xl">
              {wasBooking ? "Booking request received." : "Enquiry received."}
            </h2>
            {wasBooking ? (
              <>
                <p className="mt-4 text-lg leading-relaxed text-forest-700 text-pretty">
                  Thank you — your request is <strong className="text-forest-900">pending</strong>.
                  It is <strong className="text-forest-900">not a confirmed booking</strong> until
                  the RIFTORA team reviews it and confirms with you.
                  {result.acknowledged ? " We've emailed you a copy." : ""}
                </p>
                {result.reference && (
                  <p className="mt-5 inline-block rounded-xl border border-forest-800/20 bg-sand-50 px-5 py-3 text-sm text-forest-700">
                    Your reference:{" "}
                    <span className="font-semibold tracking-wider text-clay-700">
                      {result.reference}
                    </span>
                  </p>
                )}
              </>
            ) : (
              <p className="mt-4 text-lg leading-relaxed text-forest-700 text-pretty">
                Thank you — your enquiry has been saved and the RIFTORA team
                will be in touch to confirm details and availability.
                {result?.acknowledged ? " We've emailed you a copy." : ""}
              </p>
            )}
            <button
              type="button"
              onClick={() => setStatus("idle")}
              className="mt-8 inline-flex items-center justify-center rounded-full border border-forest-800/40 px-6 py-3 text-base font-semibold text-forest-800 transition-all hover:border-forest-800 hover:bg-forest-800/5"
            >
              {wasBooking ? "Make another request" : "Send another enquiry"}
            </button>
          </motion.div>
        </div>
      </section>
    );
  }

  const price = formatPrice(experience);

  return (
    <section id="enquiry" className="relative bg-sand-200 py-14 sm:py-20">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: "easeOut" }}
          >
            <span className="text-sm font-semibold uppercase tracking-[0.2em] text-clay-700">
              Your details
            </span>
            <h2 className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight text-forest-800 text-balance sm:text-5xl">
              Tell us about your trip.
            </h2>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-forest-700 text-pretty">
              {isBooking
                ? "Choose your experience, dates and group size, and send us a booking request."
                : "Tell us what kind of experience you're looking for, and take the first step toward planning your next escape."}
            </p>
            <div className="mt-8 rounded-2xl border border-forest-800/15 bg-sand-100 p-5">
              <p className="flex items-start gap-3 text-sm leading-relaxed text-forest-700 text-pretty">
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-clay-700" aria-hidden="true" />
                <span>
                  {isBooking
                    ? "A booking request is not a confirmed reservation. Our team reviews each request and confirms with you directly. No payment is taken on this site."
                    : "Your enquiry is sent to the RIFTORA team, who'll reply directly to confirm details. Availability is confirmed with the organiser."}
                </span>
              </p>
            </div>
          </motion.div>

          <motion.form
            noValidate
            onSubmit={handleSubmit}
            aria-label={isBooking ? "Booking request form" : "Enquiry form"}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: "easeOut", delay: 0.1 }}
            className="relative rounded-2xl border border-forest-800/15 bg-sand-50 p-6 sm:p-8"
          >
            <Honeypot value={values.website} onChange={handleChange} />

            {showToggle && (
              <div
                role="radiogroup"
                aria-label="What would you like to do?"
                className="mb-6 grid grid-cols-2 gap-1 rounded-full border border-forest-800/20 bg-sand-200 p-1"
              >
                {[
                  { id: "enquiry", label: "Send an enquiry" },
                  { id: "booking", label: "Request a booking" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={effectiveMode === m.id}
                    onClick={() => chooseMode(m.id)}
                    className={`rounded-full px-4 py-2.5 text-sm font-semibold transition-colors ${
                      effectiveMode === m.id
                        ? "bg-forest-800 text-sand-50"
                        : "text-forest-700 hover:text-forest-900"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
            {!showToggle && experience && canBook(experience) && !canEnquire(experience) && (
              <p className="mb-6 text-sm font-semibold text-clay-700">
                This experience is booked by request — fill in the details below.
              </p>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                ref={nameRef}
                label="Full name"
                name="name"
                value={values.name}
                onChange={handleChange}
                error={errors.name}
                required
                autoComplete="name"
                maxLength={120}
              />
              <Field
                label="Email"
                name="email"
                type="email"
                value={values.email}
                onChange={handleChange}
                error={errors.email}
                required
                autoComplete="email"
                maxLength={254}
              />
              <Field
                label={isBooking ? "Phone" : "Phone (optional)"}
                name="phone"
                type="tel"
                value={values.phone}
                onChange={handleChange}
                error={errors.phone}
                required={isBooking}
                autoComplete="tel"
                maxLength={25}
              />
              <Field
                label={isBooking ? "Number of travellers" : "Travellers (optional)"}
                name="guests"
                inputMode="numeric"
                value={values.guests}
                onChange={handleChange}
                error={errors.guests}
                required={isBooking}
                placeholder="e.g. 6"
                maxLength={3}
              />
              <SelectField
                label="Experience"
                name="experience"
                value={selectedId}
                onChange={handleExperienceChange}
                error={errors.experience}
                required
                options={options}
                hint={price ? `${price}${experience?.priceNote ? ` · ${experience.priceNote}` : ""}` : undefined}
              />
              {!isBooking && (
                <SelectField
                  label="Type of getaway (optional)"
                  name="interest"
                  value={interest}
                  onChange={(e) => setInterest(e.target.value)}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  placeholder="Any, or not sure yet"
                  allowEmpty
                />
              )}
              {hasDepartures ? (
                <SelectField
                  label="Departure"
                  name="departureId"
                  value={values.departureId}
                  onChange={handleChange}
                  error={errors.departureId}
                  required
                  options={departureOptions}
                  placeholder="Choose a departure..."
                  hint={chosenDeparture ? [chosenDeparture.meeting_point && `Meeting point: ${chosenDeparture.meeting_point}`, chosenDeparture.public_notes].filter(Boolean).join(" · ") || "Places are confirmed by our team." : "Scheduled departures currently open for booking requests."}
                />
              ) : isBooking && dateOptions.length > 0 ? (
                <SelectField
                  label="Preferred date"
                  name="date"
                  value={values.date}
                  onChange={handleChange}
                  error={errors.date}
                  required
                  options={dateOptions}
                  placeholder="Choose an available date..."
                  hint={experience?.availabilityNote || "These are the dates currently open for booking requests."}
                />
              ) : (
                <Field
                label={isBooking ? "Preferred date" : "Preferred date (optional)"}
                name="date"
                type="date"
                value={values.date}
                onChange={handleChange}
                error={errors.date}
                required={isBooking}
                min={
                  experience?.availableFrom && experience.availableFrom > todayISO()
                    ? experience.availableFrom
                    : todayISO()
                }
                max={experience?.availableTo || undefined}
                hint={experience?.availabilityNote || undefined}
              />
              )}
            </div>

            <div className="mt-5">
              <Field
                as="textarea"
                label={isBooking ? "Additional requirements (optional)" : "Additional message"}
                name="message"
                value={values.message}
                onChange={handleChange}
                error={errors.message}
                required={!isBooking}
                rows={4}
                maxLength={4000}
                placeholder={
                  isBooking
                    ? "Dietary needs, accessibility, celebrations, anything we should know..."
                    : "Tell us a little about what you're hoping for..."
                }
              />
            </div>

            {hasDepartures && (
              <fieldset className="mt-5 rounded-xl border border-forest-800/15 p-4">
                <legend className="px-1 text-sm font-semibold text-forest-800">For the trip team (optional)</legend>
                <div className="mt-2 space-y-4">
                  <Field as="textarea" label="Special requirements" name="specialRequirements" value={values.specialRequirements} onChange={handleChange} error={errors.specialRequirements} rows={2} maxLength={1000} placeholder="Dietary, accessibility or medical needs we should plan for" />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Emergency contact name" name="emergencyName" value={values.emergencyName} onChange={handleChange} maxLength={120} autoComplete="off" />
                    <Field label="Emergency contact phone" name="emergencyPhone" type="tel" value={values.emergencyPhone} onChange={handleChange} maxLength={30} autoComplete="off" />
                    <Field label="Relationship" name="emergencyRelation" value={values.emergencyRelation} onChange={handleChange} maxLength={60} autoComplete="off" />
                  </div>
                  <p className="text-xs text-forest-700">Emergency details are only seen by the staff running the trip.</p>
                </div>
              </fieldset>
            )}

            {serverError && (
              <p
                role="alert"
                className="mt-5 rounded-lg border border-clay-600 bg-clay-100 px-4 py-3 text-sm font-medium text-clay-800"
              >
                {serverError}
              </p>
            )}

            <button
              type="submit"
              disabled={status === "submitting"}
              aria-busy={status === "submitting"}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest-800 px-7 py-3.5 text-base font-semibold text-sand-50 transition-all hover:bg-forest-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === "submitting" ? (
                "Sending..."
              ) : (
                <>
                  {isBooking ? "Submit Booking Request" : "Send Enquiry"}
                  <Send size={17} aria-hidden="true" />
                </>
              )}
            </button>
          </motion.form>
        </div>
      </div>
    </section>
  );
}
