# Test copy of Surgery Practice

A separate copy of the app with its **own test database**. New changes are tried there first and go live only after you check them.

## How it works

| | Live app | Test copy |
|---|---|---|
| Web address | surgery-practice-app.vercel.app | the Vercel *Preview* link of the branch being tested |
| Database | your real Supabase project | a second, free Supabase project with test data only |
| Top of screen | nothing | yellow strip "TEST COPY", with an **Add sample data** button |

A preview still connected to the real database shows a **red** strip saying so. Only look at it; don't change anything there.

## One-time setup (about 10 minutes)

1. **Create the test database.** At supabase.com choose New project, name it `surgery-practice-test`, and pick the same region as the live one. The free plan allows two projects.
2. **Create its tables.** Open the SQL editor in that new project, paste the whole of `supabase/test-copy/ALL_MIGRATIONS.sql`, and press Run.
3. **Allow sign-in from preview links.** In the new project open Authentication, then URL Configuration, and add `https://*-drnivas89-jpgs-projects.vercel.app/**` to the Redirect URLs.
4. **Point Vercel previews at the test database.** In Vercel open the surgery-practice-app project, then Settings, then Environment Variables:
   - Edit `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` so they apply to **Production only**.
   - Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` again for **Preview**, with the new project's values. You'll find them in the new project under Settings, then API.
   - Add `VITE_APP_ENV` = `test` for **Preview** only.

   Claude can make these Vercel changes for you once you send the new project's URL and anon key.
5. **Redeploy the preview.** In Deployments, open the branch preview and choose Redeploy. Open it, sign up with any email, and tap **Add sample data**.

## Each change after that

1. Claude pushes the change to a branch. Vercel builds a preview, which is the test copy.
2. You try it there.
3. You say **"publish"**. The change goes to the live app, and Claude gives you any database update to run on the live project.

Cloud storage sign-in (Google Drive etc.) always returns to the live address, so test cloud backups on the live app only.
