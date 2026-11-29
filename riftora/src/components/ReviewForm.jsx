import { useState } from "react";
import { CheckCircle2, Send, Star } from "lucide-react";
import { Field, SelectField, Honeypot } from "./FormFields.jsx";
import { useExperiences } from "../lib/experienceContext.jsx";
import { postFunction, ApiError } from "../lib/api.js";
import { LIMITS, validateReview } from "../lib/validation.js";

const initial = {
  authorName: "",
  authorOrigin: "",
  experience: "",
  rating: 0,
  title: "",
  body: "",
  photoUrl: "",
  website: "", // honeypot
};

const SERVER_FIELD_MAP = {
  authorName: "authorName",
  authorOrigin: "authorOrigin",
  experienceId: "experience",
  rating: "rating",
  title: "title",
  body: "body",
  photoUrl: "photoUrl",
};

/**
 * Customer review submission. Reviews are always stored as *pending*; only a
 * signed-in owner can approve them, and only approved reviews are public.
 */
export function ReviewForm({ onDone }) {
  const experiences = useExperiences();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | submitting | success
  const [serverError, setServerError] = useState(null);

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: undefined }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const found = validateReview(values);
    setErrors(found);
    if (Object.keys(found).length) {
      const first = Object.keys(found)[0];
      document.getElementById(`review-${first === "rating" ? "rating-1" : first}`)?.focus();
      return;
    }
    setStatus("submitting");
    setServerError(null);
    try {
      await postFunction("testimonial", {
        authorName: values.authorName,
        authorOrigin: values.authorOrigin || undefined,
        experienceId: values.experience,
        rating: values.rating,
        title: values.title,
        body: values.body,
        photoUrl: values.photoUrl || undefined,
        website: values.website,
      });
      setStatus("success");
      setValues(initial);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const mapped = {};
        for (const [k, msg] of Object.entries(err.fieldErrors)) {
          if (SERVER_FIELD_MAP[k]) mapped[SERVER_FIELD_MAP[k]] = msg;
        }
        setErrors(mapped);
      }
      setServerError(err?.message || "Something went wrong. Please try again.");
      setStatus("idle");
    }
  }

  if (status === "success") {
    return (
      <div role="status" className="rounded-2xl border border-forest-800/15 bg-sand-50 p-8 text-center">
        <div className="mx-auto inline-flex rounded-2xl bg-gold-400/40 p-4 text-forest-800">
          <CheckCircle2 size={36} />
        </div>
        <h3 className="mt-5 font-display text-2xl font-semibold text-forest-800">
          Thank you for sharing your quest.
        </h3>
        <p className="mx-auto mt-3 max-w-md text-forest-700 text-pretty">
          Your review has been received and is <strong className="text-forest-900">awaiting approval</strong>.
          It will appear here once our team has read it.
        </p>
        <button
          type="button"
          onClick={onDone}
          className="mt-6 inline-flex items-center justify-center rounded-full border border-forest-800/40 px-6 py-3 text-sm font-semibold text-forest-800 transition-all hover:border-forest-800 hover:bg-forest-800/5"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-label="Share your review"
      className="relative rounded-2xl border border-forest-800/15 bg-sand-50 p-6 sm:p-8"
    >
      <Honeypot value={values.website} onChange={handleChange} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          idPrefix="review"
          label="Your name"
          name="authorName"
          value={values.authorName}
          onChange={handleChange}
          error={errors.authorName}
          required
          autoComplete="name"
          maxLength={LIMITS.reviewName}
        />
        <Field
          idPrefix="review"
          label="Where are you from? (optional)"
          name="authorOrigin"
          value={values.authorOrigin}
          onChange={handleChange}
          error={errors.authorOrigin}
          placeholder="e.g. Nairobi, Kenya"
          maxLength={LIMITS.origin}
        />
        <SelectField
          idPrefix="review"
          label="Experience you went on"
          name="experience"
          value={values.experience}
          onChange={handleChange}
          error={errors.experience}
          required
          options={experiences.map((x) => ({ value: x.id, label: x.title }))}
        />

        <fieldset aria-describedby={errors.rating ? "review-rating-error" : undefined}>
          <legend className="mb-1.5 block text-sm font-semibold text-forest-800">
            Rating<span className="ml-0.5 text-clay-700" aria-hidden="true">*</span>
          </legend>
          <div className="flex gap-1 py-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <label
                key={n}
                className="relative cursor-pointer rounded p-0.5 focus-within:ring-2 focus-within:ring-gold-500/70"
              >
                <input
                  id={`review-rating-${n}`}
                  type="radio"
                  name="rating"
                  value={n}
                  checked={values.rating === n}
                  onChange={() => {
                    setValues((p) => ({ ...p, rating: n }));
                    if (errors.rating) setErrors((p) => ({ ...p, rating: undefined }));
                  }}
                  className="sr-only"
                />
                <span className="sr-only">{n} out of 5 stars</span>
                <Star
                  size={28}
                  aria-hidden="true"
                  className={
                    n <= values.rating
                      ? "fill-gold-400 text-gold-600"
                      : "fill-transparent text-forest-800/40"
                  }
                />
              </label>
            ))}
          </div>
          {errors.rating && (
            <p id="review-rating-error" role="alert" className="text-sm font-medium text-clay-700">
              {errors.rating}
            </p>
          )}
        </fieldset>
      </div>

      <div className="mt-5 grid gap-5">
        <Field
          idPrefix="review"
          label="Review headline"
          name="title"
          value={values.title}
          onChange={handleChange}
          error={errors.title}
          required
          maxLength={LIMITS.reviewTitle}
          placeholder="Sum it up in a few words"
        />
        <Field
          idPrefix="review"
          as="textarea"
          label="Your review"
          name="body"
          value={values.body}
          onChange={handleChange}
          error={errors.body}
          required
          rows={5}
          maxLength={LIMITS.reviewBody}
          placeholder="What was it like? What would you tell a friend?"
          hint={`${values.body.trim().length}/${LIMITS.reviewBody}`}
        />
        <Field
          idPrefix="review"
          label="Link to a photo from your trip (optional)"
          name="photoUrl"
          type="url"
          value={values.photoUrl}
          onChange={handleChange}
          error={errors.photoUrl}
          placeholder="https://..."
          maxLength={LIMITS.photoUrl}
          hint="Must be a public https:// link. Photos are only shown after our team approves your review."
        />
      </div>

      {serverError && (
        <p
          role="alert"
          className="mt-5 rounded-lg border border-clay-600 bg-clay-100 px-4 py-3 text-sm font-medium text-clay-800"
        >
          {serverError}
        </p>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-forest-700/80">
          Reviews are checked by our team before they appear on the site.
        </p>
        <button
          type="submit"
          disabled={status === "submitting"}
          aria-busy={status === "submitting"}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-forest-800 px-7 py-3.5 text-base font-semibold text-sand-50 transition-all hover:bg-forest-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === "submitting" ? "Submitting..." : (<>Submit Review <Send size={17} aria-hidden="true" /></>)}
        </button>
      </div>
    </form>
  );
}
