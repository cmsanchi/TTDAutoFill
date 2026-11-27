# chandra_ttd_auto_fill

## Store description

Fill pilgrim details on the Tirumala Tirupati Devasthanams (TTD) booking portal using profiles you save in Chrome. Each profile includes the pilgrim’s full name, age, gender, identity proof type and full Aadhaar number.

Type the first letter of a saved name in a pilgrim row. A unique match fills the supported fields. If several names match, choose one or type another letter. Repeat for each pilgrim in your group.

The extension reads the booking page’s field labels, text and current field values to find the right row and guide you through fields that need manual input. On forms that block paste, the guide opens automatically and can show all saved pilgrims and full Aadhaar numbers. On forms that allow paste, choosing Start guide or Copy value can put personal information on your system clipboard.

Choose a passphrase to encrypt the profiles saved in Chrome. Unlock them once per Chrome session. The passphrase is used on your device and cannot be recovered by the developer. When you use autofill on the TTD portal, the entered pilgrim details become visible to the portal. You can try the bundled practice form locally, turn autofill off, edit your profiles or delete them. You review and submit your booking yourself.

## Distribution

Select **Unlisted**. Anyone with the published store link can install and forward it. Choose **Travel** for the pilgrimage booking use case and **English** for the language. The extension has no paid features.

## Privacy practices

**Single purpose.** Help users enter saved pilgrim details into the TTD booking form and complete any fields that require manual input.

**Storage permission.** Retain encrypted pilgrim records and the autofill setting in the user’s Chrome profile. Keep the unlocked state for the current browser session. Read the user’s saved information to match names, fill pilgrim fields, display the guide and let users edit or remove saved pilgrims.

**Site access.** The content script runs on `https://ttdevasthanams.ap.gov.in/*`. It inspects labels, current field values and page notices to recognize pilgrim rows, match the name being typed and fill or highlight the corresponding fields.

**Remote code.** Select **No**. All executable code is included in the extension package.

**Data usage.** Declare **Personally identifiable information** for the name, age, gender and government-issued identity number. Declare **Authentication information** for the local unlock passphrase, **Website content** for booking-page text and form fields, and **User activity** for locally processed name input and field interactions. The extension uses the current portal URL to reset the guide during navigation. It keeps no browsing history, keystroke logs or activity reports. The developer receives no pilgrim records or passphrases. TTD can read values placed in its form. The guide may write individual values to the system clipboard at the user’s request.

**Privacy policy URL.** https://chandra-ttd-autofill-privacy.jllabs-tech.chatgpt.site/

## Reviewer instructions

Use the included practice form to try autofill without a TTD account or a booking. The following record is fictional and intended only for this local form.

1. Open the extension popup in a fresh Chrome profile. Read the local storage, portal and clipboard disclosure. Confirm agreement and create a passphrase of at least 12 characters just for this test. Choose **Encrypt and continue**.
2. Enter **Mira Example**, age **32**, gender **Female**, and the dummy ID **000000000123**. Choose **Save pilgrim** and leave **Autofill on TTD** enabled.
3. Choose **Try a practice form**. Type **M** in the first **Full name** field. Check that the name, age, gender, Aadhaar proof and 12-digit number appear.
4. Turn on **Disable paste for practice** and type **M** again. The guide shows the matched pilgrim and groups the number as **0000 0000 0123**.
5. Fully quit and reopen Chrome. Open the extension, enter your test passphrase and choose **Unlock profiles**. Confirm that the saved pilgrim is available again.
6. To clear the test record, choose **Remove**, then **Save pilgrim**.

## Publisher notes before submitting

These disclosures describe the passphrase-protected 1.5.0 release. The publisher should personally verify that the data-use certifications match their practices, including the limits on sales, unrelated transfers, advertising and credit decisions. Use the publisher’s own verified contact information and declaration of trader status if the dashboard requests it. [Google’s User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
