import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { LogOut } from 'lucide-react';
import { Backdrop } from '../../components/layout/AppLayout';
import useSignOut from '../../components/layout/useSignOut';
import { Button, Card } from '../../components/ui/primitives';
import { setUser } from '../../features/authSlice';
import { legalApi, useAcceptTermsMutation } from '../../services/legal';
import { errMsg } from '../../utils/format';
import { PolicyDocument } from './PolicyPage';

/**
 * First sign-in of a new chairman, AO, faculty or principal account: the
 * Terms (their role's edition) must be accepted before anything else, even
 * choosing a password. Shown instead of the whole app. Asked only once; the
 * server refuses every other API until then (firstSignInTermsGate).
 */
export default function RequiredTermsAcceptance() {
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);
  const signOut = useSignOut();
  const [agreed, setAgreed] = useState(false);
  const [accept, { isLoading }] = useAcceptTermsMutation();
  const { data: doc } = legalApi.endpoints.getPolicy.useQueryState('terms');

  const onAccept = async () => {
    try {
      const legal = await accept(doc?.version ?? user?.legal?.termsVersion).unwrap();
      dispatch(setUser({ ...user, legal }));
      toast.success('Thank you. You can continue now.');
    } catch (e) {
      // A newer version was published while reading: show it and ask again.
      if (e?.data?.code === 'POLICY_VERSION_CHANGED') {
        setAgreed(false);
        dispatch(legalApi.util.invalidateTags([{ type: 'LegalPolicy', id: 'terms' }]));
      }
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="relative min-h-screen">
      <Backdrop />
      <div className="relative mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-5 px-4 py-10">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 shadow-xs">
            <img src="/logo.jpeg" alt="Logo" className="h-full w-full object-contain" />
          </div>
          <span className="text-sm font-extrabold leading-tight tracking-tight text-ink dark:text-primary-50 sm:text-[17px]">J.N.N INSTITUTE OF ENGINEERING</span>
        </div>
        <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4 text-sm">
          <p className="font-bold">Please read and agree to the Terms and Conditions</p>
          <p className="mt-1">This is a one-time step for your new account. After you agree, you will set your own password and then enter the app.</p>
        </div>
        <Card className="max-h-[60vh] overflow-y-auto p-6 sm:p-8">
          <PolicyDocument policyId="terms" headingLevel={2} />
        </Card>
        <Card className="p-5">
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary-600" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>I have read and agree to the Terms and Conditions.</span>
          </label>
          <Button className="mt-4 w-full" onClick={onAccept} loading={isLoading} disabled={!agreed || !doc}>
            Agree and continue
          </Button>
        </Card>
        <button type="button" onClick={signOut} className="inline-flex items-center justify-center gap-2 self-center text-sm font-semibold text-ink-muted hover:text-ink hover:underline dark:hover:text-white">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </div>
  );
}
