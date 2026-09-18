difference(){
  union(){
hull()
  for (i = [-1, 1])
    for (j = [-1, 1])
      translate([(25/2)*i, (25/2)*j, 0])
      cylinder(d=7, h=3, center=true);
   for (i = [-1, 1])
    for (j = [-1, 1])
      translate([(25/2)*i, (25/2)*j, 3/2+4/2])
    cylinder(d=3.5, h=4, center=true);
    }
translate([0, 0, -3/2+2/2])
rotate([0, 0, 45])
cube([15, 35*3.4, 2], center=true);


  for (i = [-1, 1])
    for (j = [-1, 1])
      translate([(25/2)*i, (25/2)*j, 0])
      cylinder(d=1.5, h=20, center=true);

hull()
  for (i = [-1, 1])
    for (j = [-1, 1])
      translate([(10/2)*i, (10/2)*j, 0])
      cylinder(d=7, h=20, center=true);

}
