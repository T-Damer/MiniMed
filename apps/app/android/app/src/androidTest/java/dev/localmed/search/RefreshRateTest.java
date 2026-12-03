package dev.localmed.search;

import static org.junit.Assert.assertEquals;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class RefreshRateTest {
    @Test
    public void leavesDisplayModeAndRefreshRateToSystem() {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            app.onActivity(activity -> {
                assertEquals(0f,
                        activity.getWindow().getAttributes().preferredRefreshRate, 0.01f);
                assertEquals(0, activity.getWindow().getAttributes().preferredDisplayModeId);
            });
        }
    }
}
