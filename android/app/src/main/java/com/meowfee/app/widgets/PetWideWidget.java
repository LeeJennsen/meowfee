package com.meowfee.app.widgets;

import com.meowfee.app.R;

/** 4×2: hunger, happiness and energy side by side; "Feed" and "Pet". The same data as PetWidget, the other size. */
public class PetWideWidget extends PetWidget {
    @Override int layout() { return R.layout.widget_pet_wide; }

    @Override boolean wide() { return true; }
}
