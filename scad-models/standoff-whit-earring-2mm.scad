$fn=32;
difference(){
union(){
  cylinder(d=4, h=8);
  cylinder(d=3, h=10);
  translate([3, 0, 4])
  rotate([90, 0, 0])
  difference(){
    hull(){
      translate([0, -1, 0])
   cube([6, 6, 3], center=true);
      translate([0, 1, 0])
   cylinder(d=6, h=3, center=true);
    }
     hull(){
      translate([0, -1, 0])
   cylinder(d=4, h=5, center=true);
      translate([0, 1, 0])
   cylinder(d=4, h=5, center=true);
    }
  }
}
cylinder(d=2, h=10);

}