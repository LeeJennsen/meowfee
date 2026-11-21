"""updates: news posts for everything new from 18 to 22 November 2026

Revision ID: b7c2e9d4f318
Revises: a3d8f1c6e204
Create Date: 2026-11-22 10:00:00
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "b7c2e9d4f318"
down_revision: str | None = "a3d8f1c6e204"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (date, kind, pinned, title, body). Plain words; newest first on the Updates page.
NEWS = [
    (
        "2026-11-22",
        "notice",
        True,
        "Meowfee has moved to app.meowfee.com",
        "The app now lives at app.meowfee.com, and meowfee.com is our new website.\n\n"
        "• Sign in again once at app.meowfee.com.\n"
        "• If you added Meowfee to your home screen from meowfee.com, add it again from app.meowfee.com. "
        "The old icon now opens the website.\n"
        "• Old links like meowfee.com/#/chat still open the right place in the app.",
    ),
    (
        "2026-11-22",
        "feature",
        False,
        "Family tree: share it, merge it, keep it safe",
        "Your family tree grew up:\n\n"
        "• Share a tree with friends as Admin, Can edit or View only. Your partner is a member too, and an admin "
        "chooses their role.\n"
        "• Keep a copy: anyone with access can save their own copy, photos and recordings included.\n"
        "• Nothing is lost: removed people go to the Trash, and changes can be undone from History.\n"
        "• Merge another tree, for example when two families join, with a review of matching people first.\n"
        "• Import from Word, GEDCOM (.ged) or a Meowfee JSON file, always with a preview. The import sheet explains "
        "each format and can copy instructions for an AI to write a file for you.\n"
        "• Export as GEDCOM or a full JSON backup.\n"
        "• Each person: Living / Deceased / Unknown, an About section, phone with call and WhatsApp, voice "
        "recordings, videos, a link to a friend, and whether they're family by blood or married in.\n"
        "• Search, branch view, generation buttons, fold any branch, colour by gender, generation, branch or "
        "living status, and choose the background (dark too). Big trees stay fast.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "22 games, with bots and friends",
        "Play has 14 new games: chess, checkers, reversi, five in a row, dots and boxes, congkak, sea battle, snakes "
        "and ladders, ludo, word scramble, trivia, sudoku, 2048 and minesweeper.\n\n"
        "Every two-player game can be played against a bot (easy, medium or hard), on one phone, with your partner, "
        "or with any friend. Rock paper scissors, tic-tac-toe, Connect Four and the others got fixes, rematches and "
        "How to play.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "Calm: help for anxiety, panic and stress",
        "A new Life tool for hard moments: a big “I'm having a panic attack” button with guided breathing and "
        "5-4-3-2-1 grounding, muscle relaxation, a worry journal, mood and anxiety check-ins with trends, short "
        "guides and helpline numbers by country. Your entries are always private. Calm isn't a replacement for "
        "professional help; if you're in danger, call your local emergency number.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "Calculator with step-by-step answers",
        "Life → Calculator has Basic, Scientific and Solve. Solve shows the working for equations (linear, "
        "quadratic, simultaneous), percentages and discounts, interest, loan repayments, unit conversions, BMI, "
        "areas and volumes, and fractions.",
    ),
    (
        "2026-11-21",
        "update",
        False,
        "Period sharing, explained simply",
        "When you share your period with your partner, they now see your full calendar and logs, read-only, with "
        "alerts for irregular cycles, so they can understand and support you. They can't change anything. "
        "Intimacy logs are never shared. Turn it on or off any time in Period settings.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "Friends chat now does what partner chat does",
        "Chats with friends have calls (voice and video), the full attachment menu (photos, camera, documents, video "
        "notes, doodles, stickers and GIFs, view once, location, polls, events, checklists), voice notes, replies, "
        "reactions, editing and unsending. Group chats have all of it except calls.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "Rooms: search inside, leave any time, a cleaner look",
        "Watch & listen now lives in Rooms. Search YouTube right in the room and tap a result to play it (Spotify "
        "and SoundCloud too, where set up). Leave a room from its header; if you own it, it passes to someone still "
        "there. Rooms have a new layout with the video as the hero, a tidy control bar, a voice and camera strip, "
        "and a folding chat. Your partner gets a tap-to-join when you open “Our room”.",
    ),
    (
        "2026-11-21",
        "feature",
        False,
        "Your talking pet is your pet",
        "Talking Meowfee now shows the pet you chose, all eight animals, with its coat, accessory, outfit and name. "
        "Your voice is pitched to suit the animal, and the sounds and buttons match it too.",
    ),
    (
        "2026-11-21",
        "update",
        False,
        "More banks and e-wallets",
        "About 110 more banks and e-wallets across Malaysia, Indonesia, Singapore, Thailand, the Philippines, Vietnam "
        "and beyond, grouped by country and searchable, including GXBank, AEON Bank, Boost Bank, DANA, OVO, GoPay, "
        "GCash, Maya, MoMo, PayPal, Wise and BPR Dana Nusantara. Not listed? Choose Other and type the name.",
    ),
    (
        "2026-11-21",
        "update",
        False,
        "Smoother everyday use",
        "• One sound at a time: starting a film, audiobook, radio or video pauses whatever was playing, and "
        "background music and pet sounds stay quiet.\n"
        "• Uploads and imports show a progress card at the top and keep going while you move around the app.\n"
        "• Icons follow your icon style everywhere, including the menu, chat and call buttons.\n"
        "• The top bar has one location button: tap to share, stop or resume; press and hold for all sharing options.\n"
        "• Buttons react to what they do: screens open with a soft ripple, saving ticks, deleting shakes.",
    ),
    (
        "2026-11-20",
        "feature",
        False,
        "Feedback, Help & FAQ",
        "Send a bug, idea or question from Feedback in the menu and follow your ticket and its replies. Help & FAQ "
        "explains every part of Meowfee in plain words, with search.",
    ),
    (
        "2026-11-20",
        "fix",
        False,
        "Fixes",
        "Chat no longer disappears or squashes when you switch quickly. Leaving a game goes back to Play. The menu "
        "stays above floating buttons. Custom sounds and MP3s play. The Congkak board fits small phones. No more "
        "“null” on screen.",
    ),
    (
        "2026-11-20",
        "notice",
        False,
        "Your data is never deleted",
        "Meowfee doesn't delete your data. Things only go away if you delete them, set messages to disappear, or "
        "delete your account. Even if Meowfee ever closed, your data would stay downloadable until you asked us to "
        "delete it.",
    ),
]

TABLE = sa.table(
    "announcements",
    sa.column("title", sa.String),
    sa.column("body", sa.Text),
    sa.column("kind", sa.String),
    sa.column("pinned", sa.Boolean),
    sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    rows = []
    for i, (day, kind, pinned, title, body) in enumerate(reversed(NEWS)):
        # same-day posts keep their order: later in the list = a little earlier in time
        at = datetime.fromisoformat(day).replace(hour=9, minute=i, tzinfo=UTC)
        at = min(at, datetime.now(UTC) - timedelta(minutes=len(NEWS) - i))  # never dated in the future
        rows.append(
            {"title": title, "body": body, "kind": kind, "pinned": pinned, "created_at": at, "updated_at": at}
        )
    op.bulk_insert(TABLE, rows)


def downgrade() -> None:
    titles = [n[3] for n in NEWS]
    op.execute(sa.delete(TABLE).where(TABLE.c.title.in_(titles)))
