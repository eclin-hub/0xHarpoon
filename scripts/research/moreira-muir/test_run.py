import unittest
from run import series, replay, select, fit
class Checks(unittest.TestCase):
 def test_target_uses_only_previous_month(self):
    a=[(.01*(-1)**i,0) for i in range(20)]
    b=[(.10*(-1)**i,0) for i in range(20)]
    self.assertEqual(series({'201501':a,'201502':a})[0][2],series({'201501':a,'201502':b})[0][2])
 def test_delay_and_costs(self):
    bars=[(.50,0),(.10,0),(0,0)]
    r,turn=replay([('201801',bars,1,0,0)],lambda _:1,.01)
    self.assertAlmostEqual(r[0][0],.99*1.1*.99-1)
    self.assertEqual(turn,2)
 def test_wealth_conservation_cash(self):
    r,turn=replay([('201801',[(.5,0),(-.2,.001)],1,0,0)],lambda _:0,.5)
    self.assertAlmostEqual(r[0][0],r[0][1])
    self.assertEqual(turn,0)
 def test_frozen_calibration(self):
    data=[('201501',[],1,.1,0),('201502',[],2,-.01,0),('201801',[],.5,.7,0)]
    trained=fit(select(data,('201501','201512')))
    data[-1]=('201801',[],.000001,-.9,0)
    self.assertEqual(trained,fit(select(data,('201501','201512'))))
if __name__=='__main__':unittest.main()
