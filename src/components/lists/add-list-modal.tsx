import { useLayoutEffect, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { CustomFieldControls } from "@/components/lists/list-settings";
import type { AppState, RatingDefinition } from "@/lib/types";
import type { AddListStep } from "@/lib/routes";

type CustomFieldDraft = {
  id: string;
  name: string;
  type: RatingDefinition["type"];
  icon: string;
  options: string;
  min: string;
  max: string;
};

function emptyCustomFieldDraft(): CustomFieldDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: "",
    type: "choice",
    icon: "tag",
    options: "",
    min: "1",
    max: "5",
  };
}

export function AddListModal({
  state,
  step,
  onStepChange,
  onBackStep,
  onClose,
}: {
  state: AppState;
  step: AddListStep;
  onStepChange: (step: AddListStep) => void;
  onBackStep: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.scrollTop = 0;
    (nameRef.current ?? headingRef.current)?.focus();
  }, [step]);

  const [name, setName] = useState("");
  const [fields, setFields] = useState<CustomFieldDraft[]>([]);
  const [restaurantQuery, setRestaurantQuery] = useState("");
  const [selectedRestaurantIds, setSelectedRestaurantIds] = useState<number[]>([]);

  const serializedFields = JSON.stringify(
    fields.filter((f) => f.name.trim()).map(({ name, type, icon, options, min, max }) => ({ name, type, icon, options, min, max })),
  );
  const serializedRestaurantIds = JSON.stringify(selectedRestaurantIds);

  const filteredRestaurants = state.allRestaurants.filter((r) => {
    const needle = restaurantQuery.trim().toLowerCase();
    if (!needle) return true;
    return [r.name, r.address].filter(Boolean).join(" ").toLowerCase().includes(needle);
  });

  const updateField = (id: string, patch: Partial<CustomFieldDraft>) => {
    setFields((c) => c.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };
  const toggleRestaurant = (id: number) => {
    setSelectedRestaurantIds((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  };

  return (
    <dialog
      ref={dialogRef}
      className="add-list-modal"
      aria-label="Add list"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}
    >
      <header className="drawer-head">
        <div>
          <p className="kicker">Add list</p>
          <h2 ref={headingRef} tabIndex={-1}>{step === "details" ? "List details" : step === "fields" ? "Custom ratings" : "Restaurants"}</h2>
        </div>
        <button className="ghost-button icon-button" onClick={onClose} aria-label="Close add list"><X size={18} /></button>
      </header>
      <form
        action="/mutate" method="post"
        className="add-list-form"
        onSubmit={(e) => { if (step !== "restaurants") { e.preventDefault(); if (step === "details" && name.trim()) onStepChange("fields"); if (step === "fields") onStepChange("restaurants"); } }}
      >
        <input type="hidden" name="__action" value="createList" />
        <input type="hidden" name="name" value={name} />
        <input type="hidden" name="customFieldsJson" value={serializedFields} />
        <input type="hidden" name="restaurantIdsJson" value={serializedRestaurantIds} />
        <div className="add-list-steps" aria-label="Add list steps">
          <span className={step === "details" ? "active" : ""}>Details</span>
          <span className={step === "fields" ? "active" : ""}>Ratings</span>
          <span className={step === "restaurants" ? "active" : ""}>Restaurants</span>
        </div>
        {step === "details" ? (
          <section className="stack-form">
            <input ref={nameRef} aria-label="List name" placeholder="List name" required value={name} onChange={(e) => setName(e.target.value)} />
          </section>
        ) : null}
        {step === "fields" ? (
          <section className="stack-form">
            <p className="microcopy">Ratings are optional. You can add them later in List settings.</p>
            {fields.length > 0 && (
              <div className="wizard-field-list">
                {fields.map((f) => (
                  <div className="wizard-field-card" key={f.id}>
                    <CustomFieldControls field={f} onChange={(p) => updateField(f.id, p)} />
                    <button type="button" className="ghost-button" onClick={() => setFields((c) => c.filter((x) => x.id !== f.id))}>Remove</button>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="ghost-button" onClick={() => setFields((c) => [...c, emptyCustomFieldDraft()])}><Plus size={16} /> Add attribute</button>
          </section>
        ) : null}
        {step === "restaurants" ? (
          <section className="stack-form">
            <label className="search-box add-list-search">
              <Search size={17} />
              <input
                value={restaurantQuery}
                onChange={(e) => setRestaurantQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                placeholder="Search existing restaurants"
              />
            </label>
            <div className="restaurant-picker-list">
              {filteredRestaurants.map((r) => {
                const checked = selectedRestaurantIds.includes(r.id);
                return (
                  <label className={`restaurant-picker-row ${checked ? "selected" : ""}`} key={r.id}>
                    <input type="checkbox" checked={checked} onChange={() => toggleRestaurant(r.id)} />
                    <span><strong>{r.name}</strong><small>{r.address}</small></span>
                  </label>
                );
              })}
              {!filteredRestaurants.length ? <p className="muted">No existing restaurants match.</p> : null}
            </div>
          </section>
        ) : null}
        <footer className="form-actions add-list-actions">
          {step === "details" ? null : <button type="button" className="ghost-button" onClick={onBackStep}>Back</button>}
          {step === "restaurants" ? (
            <button key="submit" type="submit" disabled={!name.trim()}>Create list</button>
          ) : (
            <button key="next" type="button" onClick={() => onStepChange(step === "details" ? "fields" : "restaurants")} disabled={step === "details" && !name.trim()}>Next</button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
