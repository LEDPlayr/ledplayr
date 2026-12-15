// Asking a yes-or-no question in LEDPlayr's own dialog, in place of the browser's
// confirm(). The dialog is the Ask component, in the root layout.
import { beforeNavigate, goto } from "$app/navigation";

export type Question = {
  /** The question, such as "Leave without saving your changes to the layout?" */
  message: string;
  /** More about what happens, under the question. */
  detail?: string;
  /** The button that goes ahead, such as "Leave". */
  yes: string;
  /** The button that doesn't, such as "Stay". */
  no?: string;
  /** Going ahead deletes something for good, so the yes is a red Delete button. */
  deletes?: boolean;
};

type Asking = Question & { answer: (yes: boolean) => void };

/** The question being asked now, for the Ask component to show. Raw, so it's the same
 * object ask() made, and answering can tell it's still the one showing. */
class Current {
  current: Asking | undefined = $state.raw();
}
export const asking = new Current();

/** Asks the question, and resolves true if the answer is yes. A question asked while
 * another is showing replaces it, and the first is answered no. */
export function ask(question: Question): Promise<boolean> {
  asking.current?.answer(false);
  return new Promise((resolve) => {
    const current: Asking = {
      ...question,
      answer: (yes) => {
        if (asking.current === current) asking.current = undefined;
        resolve(yes);
      },
    };
    asking.current = current;
  });
}

/** Asks before leaving a page with unsaved changes. Call it while a component is being
 * set up, like beforeNavigate.
 *
 * Leaving LEDPlayr altogether, by closing the tab or reloading, still shows the
 * browser's own question: browsers don't let a page show its own then. */
export function guardLeaving(unsaved: () => boolean, message: string): void {
  let leaving = false;
  beforeNavigate((navigation) => {
    if (leaving || !unsaved()) return;
    navigation.cancel();
    const to = navigation.to?.url;
    if (navigation.willUnload || !to) return;
    void ask({ message, yes: "Leave", no: "Stay" }).then((yes) => {
      if (!yes) return;
      leaving = true;
      // Where it was already going, so the link was resolved when it was made
      // eslint-disable-next-line svelte/no-navigation-without-resolve
      void goto(to).finally(() => (leaving = false));
    });
  });
}
