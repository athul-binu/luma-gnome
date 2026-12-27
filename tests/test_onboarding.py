"""Validate the graphical installer's first-run payload without a desktop."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'tools'))
from onboarding import DEFAULTS, validate


class OnboardingTests(unittest.TestCase):
    def test_optional_integrations_are_off(self):
        settings = validate(DEFAULTS)
        for key in ('show-weather', 'show-codex', 'show-claude', 'clipboard-enabled', 'notification-previews'):
            self.assertFalse(settings[key].unpack(), key)

    def test_city_and_time_zones(self):
        settings = validate({**DEFAULTS, 'weather-city':' TVM ', 'cities':['Asia/Kolkata','Asia/Kolkata']})
        self.assertTrue(settings['show-weather'].unpack())
        self.assertEqual(settings['weather-city'].unpack(), 'TVM')
        self.assertEqual(settings['cities'].unpack(), ['Asia/Kolkata'])

    def test_rejects_unexpected_settings_types_and_ranges(self):
        for values in [{'cities':['No/SuchZone']}, {'cities':['UTC']*7}, {'pill-height':False},
                       {'pill-height':49}, {'show-cpu':'yes'}, {'manage-session':False}]:
            with self.subTest(values=values), self.assertRaises(ValueError):
                validate({**DEFAULTS, **values})
        with self.assertRaises(ValueError):
            validate({})
