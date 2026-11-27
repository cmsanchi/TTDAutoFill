# chandra_ttd_auto_fill for Chrome

Save your family's pilgrim details once. On the official TTD booking portal, type the first letter of a saved name in a pilgrim row to fill that person's details. [Open the TTD portal](https://ttdevasthanams.ap.gov.in/)

## Install

1. Open `chrome://extensions` in desktop Chrome and turn on **Developer mode**.
2. Choose **Load unpacked** and select the **extension** folder in this project. It contains `manifest.json`.
3. Open **chandra_ttd_auto_fill** from Chrome’s Extensions menu. Pin it if you want it on the toolbar.

For an existing installation, click the extension’s **Reload** button on `chrome://extensions`, then refresh any open practice or booking page.

## Save and use your profiles

1. Enter each pilgrim’s name and age, choose **Male** or **Female**, and enter their 12-digit **Aadhaar number**. The editor shows all digits on one line.
2. Choose **Add pilgrim** for each additional person, then **Save pilgrim** once for the whole group. Choose **View all pilgrims** to see everyone you’ve saved in booking order. Unused blank cards are skipped. If a card is partially filled, the editor highlights the field it still needs. If an older profile used another ID, enter its Aadhaar before using it for autofill.
3. Leave **Autofill on TTD** enabled. Choose **Try a practice form** for a local rehearsal, or sign in to the official portal and open the pilgrim form for your slot.
4. Type the first letter in the **Full name** field of the row you want to fill. A unique match completes the name and fills the available age, gender, proof and Aadhaar fields. If several profiles match, choose a name from the list or type more letters. Repeat in any row, in any order.
5. When paste is disabled, the guide follows the pilgrim whose name you matched. Autofill completes the fields the page accepts. If a field still needs your input, the guide highlights it automatically and shows the saved value. To switch pilgrims, start typing in another row’s **Full name** field.
6. On **Virtual Seva → Gruhastha Details** and **Sri PAT → Pilgrim Details**, type the first letter of a saved name and choose **Auto-copy this pilgrim**. When the guide says **Copied**, press **Ctrl+V** in the highlighted name field. On accommodation, Sri PAT and Special Entry Darshan (SED), type the age shown in the guide when the portal filters Ctrl+V. On Virtual Seva, paste the age when the guide says **Copied**. Choose **Gender** and **Aadhaar Card** in the portal’s dropdowns, then press **Ctrl+V** for the Aadhaar number when it’s ready. Choose **Stop auto-copy** to stop early. Each pilgrim needs their own click. If the site blocks paste in a field, type the displayed value there.
7. On other pages that allow paste, choose **Start guide** if a field still needs your input. The guide copies each pasteable value. Press **Ctrl+V** (**⌘V** on Mac), or choose the indicated dropdown option. Review the completed details before submitting your booking.

The guide displays Aadhaar numbers in three groups of four digits. Autofill and **Copy value** use the 12 digits without spaces. Choose **View all pilgrims** in the guide to see everyone’s details, or **Hide pilgrims** to close the list. On forms that block paste, the list opens automatically. Drag the guide by its header to move it away from the field you’re typing in.

The reference extension reports that TTD clears automatic entries on some forms and disables paste on others. Fully automatic entry depends on what the live form accepts. This extension recognizes English field labels and common native controls. [Reference guide](https://www.ttddarshanautofill.com/quick-paste-tutorial.html)

On `ttdevasthanams.ap.gov.in`, the extension watches for pilgrim fields across the site, including after navigation and when the form loads later. Type a saved name’s first letter in the row. Sri PAT uses protected controls, so follow the guide for text entry and choose the indicated options on the page.

For accommodation, Angapradakshinam, Arjitha Seva, and Special Entry Darshan, select a date and pilgrim count first. On the next screen, type a saved name’s first letter in the desired pilgrim row. The guide follows the active row. Choose gender and ID proof in the portal.

On accommodation bookings, select the location, dates, room and pilgrim count offered by the portal. On the editable **Pilgrim Details** step, type a saved name’s first letter. A linked Darshan booking may instead show existing guests and ask for contact details. The saved pilgrim profiles contain only name, age, gender, proof type and number.

On the legacy portal at `tirupatibalaji.ap.gov.in`, type a saved pilgrim's first letter in **Enter Name** on SRIVANI, accommodation, darshan, seva, and DIP registration pilgrim forms. Both the first pilgrim and accompanying rows are supported. Follow the highlighted field when manual input is required. On these supported forms, a unique name prefix fills the name, age, gender, Aadhaar proof and number through the form controls, including fields that disable paste. The guide highlights any field the portal requires you to enter. Review the completed row before continuing.

## Profile storage

Version 1.4.12 saves pilgrim details unencrypted in this Chrome profile and opens directly to the editor. Anyone with access to that profile can view them. Profiles previously encrypted by version 1.5.0 can be opened in that version with their original passphrase. **Auto-copy this pilgrim** places the name, age, and Aadhaar on your system clipboard as you reach each field. The last copied value stays there until you copy something else. **Start guide** and **Copy value** also use the clipboard. To delete a pilgrim, choose **Remove** and then **Save pilgrim**. Removing the extension from Chrome deletes its local profiles.

## Browser tests

With Node.js, Playwright and its Chromium browser installed, run `node --test tests/extension.test.cjs tests/password-free-upgrade.test.cjs`. The tests load the unpacked extension in temporary browser profiles and use local booking forms with fictitious pilgrim records.
