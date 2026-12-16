import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface WebhookPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  record: {
    id: string;
    user_id: string;
    status: 'pending' | 'shipped' | 'delivered';
  };
  old_record?: {
    status?: 'pending' | 'shipped' | 'delivered';
  };
}

// Feature #17: Edge Function triggered by Database Webhook when orders.status becomes 'shipped'
Deno.serve(async (req: Request) => {
  try {
    const payload = (await req.json()) as WebhookPayload;

    if (
      payload.type !== 'UPDATE' ||
      payload.record?.status !== 'shipped' ||
      payload.old_record?.status === 'shipped'
    ) {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'Status did not change to shipped' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('push_token')
      .eq('id', payload.record.user_id)
      .single();

    if (profileError || !profile?.push_token) {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'No Expo push token found for user' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const expoResponse = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: profile.push_token,
        sound: 'default',
        title: 'Your order has shipped!',
        body: `Order #${payload.record.id.slice(0, 8)} is on its way.`,
        data: { orderId: payload.record.id },
      }),
    });

    const expoResult = await expoResponse.json();

    return new Response(JSON.stringify({ sent: true, expoResult }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error).message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
