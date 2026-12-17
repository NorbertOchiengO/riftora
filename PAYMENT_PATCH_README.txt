RIFTORA payment patch (M-Pesa code confirmation + order confirmation emails)

Unzip over your project folder so the paths line up (say yes to replace files).
Then, in PowerShell from the project folder, one line at a time:

  supabase db push --remote
  supabase functions deploy order-notify
  supabase functions deploy shop-order-status
  supabase functions deploy mpesa-callback
  supabase functions deploy stripe-webhook
  git add .
  git commit -m "M-Pesa code confirmation and order emails"
  git push

Payments stay OFF until the function secret SHOP_PAYMENTS_ENABLED is exactly true
(see the "Shop payments" section of riftora/README.md for the Safaricom sandbox secrets).
