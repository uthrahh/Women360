import { AppLockSetting } from "./AppLockSetting";
import { CoachingTab } from "./CoachingTab";
import { useSearchParams } from "react-router-dom";
import { useSounds } from "@/hooks/useSounds";
import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "@/context/AppContext";
import { userService, type EmergencyContact as EmergencyContactData } from "@/services/userService";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useNavigate } from "react-router-dom";
import { SecurityTab } from "./SecurityTab";
import { FeedbackTab } from "./FeedbackTab";
import { CoachAccessTab } from "./CoachAccessTab";
import { YourDataTab } from "./YourDataTab";
import { ProfileCard } from "./ProfileCard";
import { Hint } from "@/components/ui/Hint";
import { ToggleRow } from "@/components/ui/ToggleRow";
import { RemindersTab } from "./RemindersTab";

export default function SettingsPage() {
  const sounds = useSounds();
  const { auth, theme, senior } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();

  const [name, setName] = useState(auth.user?.name ?? "");
  const [dob, setDob] = useState(auth.user?.dateOfBirth ?? "");
  const [nameError, setNameError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [contact, setContact] = useState<EmergencyContactData>({ name: "", phone: "", relationship: "" });
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [savingContact, setSavingContact] = useState(false);
  const [contactLoaded, setContactLoaded] = useState(false);

  useEffect(() => {
    userService
      .getEmergencyContact()
      .then((c) => {
        if (c) setContact({ name: c.name, phone: c.phone, relationship: c.relationship ?? "" });
        setContactLoaded(true);
      })
      .catch(() => setContactLoaded(true));
  }, []);

  async function handleSaveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim()) {
      setNameError("Enter your full name.");
      return;
    }
    setNameError("");
    setSavingProfile(true);
    try {
      const updated = await userService.updateProfile({ name: name.trim(), dateOfBirth: dob || undefined });
      auth.refreshUser(updated);
      toast.show("Profile saved");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Couldn't save your profile. Please try again.", { tone: "error" });
    } finally {
      setSavingProfile(false);
    }
  }

  // Switches that change what the app shows her. Saved at once; the menus follow.
  async function setFeature(patch: { cycleTracking?: boolean; gameMode?: boolean }, done: string) {
    try {
      auth.refreshUser(await userService.updateProfile(patch));
      toast.show(done);
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Couldn't save that. Please try again.", { tone: "error" });
    }
  }

  async function handleSaveEmergency(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!contact.name.trim()) errs.name = "Enter a contact name.";
    if (!contact.phone.trim()) errs.phone = "Enter a phone number.";
    setContactErrors(errs);
    if (Object.keys(errs).length) return;

    setSavingContact(true);
    try {
      await userService.updateEmergencyContact({
        name: contact.name.trim(),
        phone: contact.phone.trim(),
        relationship: contact.relationship?.trim() || undefined,
      });
      toast.show("Emergency contact saved");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "Couldn't save that contact. Please try again.", { tone: "error" });
    } finally {
      setSavingContact(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <h1 className="font-display text-3xl font-semibold">Settings</h1>
        <p className="text-[var(--w360-text-muted)] mt-1">Your profile, accessibility and privacy preferences.</p>
      </div>

      <ProfileCard />

      <Tabs
        urlParam="tab"
        defaultTab={["features", "coaching", "essentials", "emergency", "reminders", "security", "data", "feedback"].includes(params.get("tab") ?? "") ? params.get("tab")! : "profile"}
        tabs={[
          {
            id: "profile", label: "Profile",
            content: (
              <Card><CardBody className="pt-5">
                <form className="flex flex-col gap-4" onSubmit={handleSaveProfile}>
                  <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} error={nameError} required />
                  <Input label="Email" value={auth.user?.email ?? ""} type="email" disabled hint="Email can't be changed yet." hintAlways />
                  <Input label="Date of birth" type="date" value={dob ?? ""} onChange={(e) => setDob(e.target.value)} />
                  <div className="flex gap-2">
                    <Button size="sm" type="submit" disabled={savingProfile}>{savingProfile ? "Saving…" : "Save changes"}</Button>
                    <Button size="sm" variant="secondary" type="button" onClick={() => { auth.logout(); nav("/login"); }}>Log out</Button>
                  </div>
                </form>
              </CardBody></Card>
            ),
          },
          {
            id: "features", label: "Features",
            content: (
              <Card><CardBody className="pt-5 flex flex-col gap-5">
                <ToggleRow
                  title="Cycle tracker"
                  description="Periods, cycle predictions and symptoms. Turn it off if you don't have periods or don't want to track them; nothing already logged is deleted."
                  checked={auth.user?.cycleTracking !== false}
                  onChange={() => setFeature({ cycleTracking: auth.user?.cycleTracking === false }, auth.user?.cycleTracking === false ? "Cycle tracker on" : "Cycle tracker off")}
                />
                <AppLockSetting />
                <ToggleRow
                  title="Game mode"
                  description="Points, levels, a daily run and quests for looking after yourself. Nothing is taken away for a missed day, and nothing rewards a number on a scale."
                  checked={!!auth.user?.gameMode}
                  onChange={() => setFeature({ gameMode: !auth.user?.gameMode }, auth.user?.gameMode ? "Game mode off" : "Game mode on. Your points include what you've already logged.")}
                />
              </CardBody></Card>
            ),
          },
          {
            id: "accessibility", label: "Accessibility",
            content: (
              <Card><CardBody className="pt-5 flex flex-col gap-5">
                <ToggleRow
                  title="Senior Mode"
                  description="A simplified, larger, single-purpose way to use Women360."
                  checked={senior.seniorMode}
                  onChange={senior.toggleSeniorMode}
                />
                <ToggleRow
                  title="Dark mode"
                  description="Easier on the eyes in low light — deliberately designed, not just inverted."
                  checked={theme.theme === "dark"}
                  onChange={theme.toggle}
                />
                <ToggleRow
                  title="Match my device"
                  description="Follow your phone or computer's light and dark setting, and change with it."
                  checked={theme.followingDevice}
                  onChange={() => (theme.followingDevice ? theme.setTheme(theme.theme) : theme.followDevice())}
                />
                <ToggleRow
                  title="Interface sounds"
                  description="Quiet clicks and tones when you spin a picker, type a new password or enter a code. Nothing depends on hearing them."
                  checked={sounds.on}
                  onChange={sounds.toggle}
                />
              </CardBody></Card>
            ),
          },
          {
            id: "essentials", label: "Customize essentials",
            content: (
              <Card><CardBody className="pt-5">
                <Hint id="settings-essentials" className="text-sm text-[var(--w360-text-muted)] mb-4">Choose which functions appear on your Senior Mode home screen.</Hint>
                <div className="flex flex-col gap-1">
                  {senior.essentials.map((e) => (
                    <label key={e.key} className="flex items-center gap-3 py-2.5 border-b border-[var(--w360-border)] last:border-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={e.enabled}
                        onChange={() => senior.toggleEssential(e.key)}
                        className="w-5 h-5 accent-[var(--w360-accent)]"
                      />
                      <span className="text-sm senior:text-lg">{e.label}</span>
                    </label>
                  ))}
                </div>
              </CardBody></Card>
            ),
          },
          {
            id: "emergency", label: "Emergency contact",
            content: (
              <Card><CardBody className="pt-5">
                {!contactLoaded ? (
                  <p className="text-sm text-[var(--w360-text-muted)]">Loading…</p>
                ) : (
                  <form className="flex flex-col gap-4" onSubmit={handleSaveEmergency}>
                    <Input
                      label="Contact name"
                      placeholder="e.g. Priya Menon (daughter)"
                      value={contact.name}
                      onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
                      error={contactErrors.name}
                    />
                    <Input
                      label="Phone number"
                      placeholder="+91 98xxxxxxx"
                      type="tel"
                      value={contact.phone}
                      onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
                      error={contactErrors.phone}
                    />
                    <Input
                      label="Relationship (optional)"
                      placeholder="e.g. Daughter"
                      value={contact.relationship ?? ""}
                      onChange={(e) => setContact((c) => ({ ...c, relationship: e.target.value }))}
                    />
                    <Button size="sm" type="submit" className="w-fit" disabled={savingContact}>
                      {savingContact ? "Saving…" : "Save emergency contact"}
                    </Button>
                  </form>
                )}
              </CardBody></Card>
            ),
          },
          { id: "reminders", label: "Reminders", content: <RemindersTab /> },
          { id: "security", label: "Security", content: <SecurityTab /> },
          { id: "data", label: "Your data", content: <YourDataTab /> },
          { id: "feedback", label: "Feedback", content: <FeedbackTab /> },
          { id: "coaching", label: "Your coaches", content: <CoachingTab /> },
          {
            id: "privacy", label: "Privacy & sharing",
            content: (
              <div className="flex flex-col gap-5">
                <CoachAccessTab />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
