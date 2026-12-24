/**
 * What a parent agrees to at sign-up. A changed text needs a new version, because the version is saved with the consent.
 * This is a draft: a person must check it, and export and delete must work, before real data goes in.
 */
export const CONSENT = {
  version: "draft-4",
  text: [
    "CradlePath keeps your email address, the name that you choose for your child, the birth date, the sex and the vaccine doses.",
    "If you add a photo of the vaccine card, it keeps the photo. Your phone first removes the place and the time from the file.",
    "It uses all this only to show the vaccine dates and to remind you.",
    "A company, Resend, sends the emails. It gets your email address, the name of the child and the date of the visit. It does not get the vaccines.",
    "Each parent that you link to the child can see and change the record.",
    "You can export or delete all of it on the page Account. A deleted record stays in our safety copies for up to 14 days more.",
    "CradlePath does not give medical advice. The card and the health worker are always right.",
  ].join("\n"),
} as const;
